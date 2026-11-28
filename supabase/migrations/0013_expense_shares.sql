-- Shared expenses: one expense row per bill, split across farms in expense_shares.
-- Adds the money views and the per-year farm ranking function.

-- 1. Expenses become user-owned
alter table expenses add column user_id uuid references auth.users on delete cascade;
update expenses e set user_id = f.user_id from farms f where f.id = e.farm_id;
alter table expenses alter column user_id set not null;
alter table expenses alter column user_id set default auth.uid();

-- 2. Shares
create table expense_shares (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references expenses on delete cascade,
  farm_id uuid not null references farms on delete cascade,
  amount numeric(12,2) not null check (amount >= 0),
  unique (expense_id, farm_id)
);
create index expense_shares_farm_idx on expense_shares(farm_id);

alter table expense_shares enable row level security;
create policy expense_shares_owner on expense_shares for all
  using (
    exists (select 1 from farms f where f.id = farm_id and f.user_id = (select auth.uid()))
    and exists (select 1 from expenses e where e.id = expense_id and e.user_id = (select auth.uid())))
  with check (
    exists (select 1 from farms f where f.id = farm_id and f.user_id = (select auth.uid()))
    and exists (select 1 from expenses e where e.id = expense_id and e.user_id = (select auth.uid())));

-- 3. Legacy expenses: one share carrying the full amount
insert into expense_shares (expense_id, farm_id, amount)
select id, farm_id, amount from expenses;

-- 4. Drop the old per-farm column and its policy
drop policy expenses_owner on expenses;
drop index expenses_farm_date;
alter table expenses drop column farm_id;

create policy expenses_owner on expenses for all
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create index expenses_user_date on expenses(user_id, date desc);

grant select, insert, update, delete on expense_shares to authenticated, service_role;
revoke update on expense_shares from authenticated;

-- 5. Save an expense with its shares atomically
create function save_expense(
  p_date date, p_category text, p_amount numeric, p_notes text, p_shares jsonb
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id uuid;
  v_n int;
  v_distinct int;
  v_owned int;
  v_sum numeric;
begin
  if p_shares is null or jsonb_typeof(p_shares) <> 'array' or jsonb_array_length(p_shares) = 0 then
    raise exception 'choose at least one farm';
  end if;

  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'shares must add up to the total';
  end if;
  if exists (select 1 from jsonb_array_elements(p_shares) s where s ->> 'farm_id' is null) then
    raise exception 'choose at least one farm';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_shares) s
    where s ->> 'amount' is null
       or (s ->> 'amount')::numeric < 0
       or (s ->> 'amount')::numeric <> round((s ->> 'amount')::numeric, 2)
  ) then
    raise exception 'shares must add up to the total';
  end if;

  select count(*), count(distinct (s ->> 'farm_id')::uuid), coalesce(sum((s ->> 'amount')::numeric), 0)
    into v_n, v_distinct, v_sum
  from jsonb_array_elements(p_shares) s;

  if v_n <> v_distinct then
    raise exception 'a farm appears twice';
  end if;

  select count(*) into v_owned
  from farms f
  where f.user_id = (select auth.uid())
    and f.id in (select (s ->> 'farm_id')::uuid from jsonb_array_elements(p_shares) s);
  if v_owned <> v_n then
    raise exception 'farm not found';
  end if;

  if v_sum <> p_amount then
    raise exception 'shares must add up to the total';
  end if;

  insert into expenses (date, category, amount, notes)
  values (p_date, lower(btrim(p_category)), p_amount, p_notes)
  returning id into v_id;

  insert into expense_shares (expense_id, farm_id, amount)
  select v_id, (s ->> 'farm_id')::uuid, (s ->> 'amount')::numeric
  from jsonb_array_elements(p_shares) s;

  return v_id;
end $$;

-- 6. Money views
create view farm_money_monthly with (security_invoker = true) as
with rev as (
  select farm_id, month, sum(net) as revenue
  from sales_monthly
  group by farm_id, month
),
exp as (
  select es.farm_id, date_trunc('month', e.date)::date as month, sum(es.amount) as expenses
  from expense_shares es join expenses e on e.id = es.expense_id
  group by es.farm_id, date_trunc('month', e.date)
)
select coalesce(rev.farm_id, exp.farm_id) as farm_id,
  coalesce(rev.month, exp.month) as month,
  coalesce(rev.revenue, 0) as revenue,
  coalesce(exp.expenses, 0) as expenses,
  coalesce(rev.revenue, 0) - coalesce(exp.expenses, 0) as profit
from rev full outer join exp on rev.farm_id = exp.farm_id and rev.month = exp.month;

create view expense_category_monthly with (security_invoker = true) as
select es.farm_id, date_trunc('month', e.date)::date as month, e.category, sum(es.amount) as amount
from expense_shares es join expenses e on e.id = es.expense_id
group by es.farm_id, date_trunc('month', e.date), e.category;

-- 7. Per-farm ranking for a year (active farms owned by the caller, zeros when no data)
create function farm_money_year(p_year int)
returns table (
  farm_id uuid, farm_name text, acreage numeric, trees int,
  revenue numeric, expenses numeric, profit numeric, nuts numeric, tons numeric
)
language sql stable
security invoker
set search_path = public
as $$
  with today as (
    select (now() at time zone 'Asia/Kolkata')::date as d
  ),
  pe as (
    select least(make_date(p_year, 12, 31), today.d) as d from today
  ),
  base as (
    select f.id, f.name, f.acreage,
      coalesce(tree_count_on(f.id, (select d from pe)), 0) as trees
    from farms f
    where f.active and f.user_id = (select auth.uid())
  )
  select b.id, b.name, b.acreage, b.trees,
    coalesce(r.revenue, 0), coalesce(x.expenses, 0),
    coalesce(r.revenue, 0) - coalesce(x.expenses, 0),
    coalesce(p.nuts, 0), coalesce(p.tons, 0)
  from base b
  left join lateral (
    select sum(sm.net) as revenue from sales_monthly sm
    where sm.farm_id = b.id and extract(year from sm.month) = p_year
  ) r on true
  left join lateral (
    select sum(es.amount) as expenses
    from expense_shares es join expenses e on e.id = es.expense_id
    where es.farm_id = b.id and extract(year from e.date) = p_year
  ) x on true
  left join lateral (
    select
      sum(case when h.method = 'mudi' then h.coconut_count end)::numeric as nuts,
      sum(case when h.method = 'ton' then h.weight_ton end) as tons
    from harvests h
    where h.farm_id = b.id and extract(year from h.harvest_date) = p_year
  ) p on true
  order by b.name
$$;

-- 8. Grants
grant select on farm_money_monthly, expense_category_monthly to authenticated, service_role;
grant execute on function save_expense(date, text, numeric, text, jsonb), farm_money_year(int)
  to authenticated, service_role;
