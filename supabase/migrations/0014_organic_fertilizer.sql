-- Organic fertilizer (sold by the load), application costing, linked expenses and yearly NPK targets.

-- 1. Master: unit, kg per load, Tamil name
alter table fertilizer_master
  add column unit text not null default 'kg' check (unit in ('kg', 'load')),
  add column kg_per_load numeric(10,2),
  add column name_ta text;
alter table fertilizer_master add constraint fertilizer_master_load_check check (
  (unit = 'load' and kg_per_load is not null and kg_per_load > 0)
  or (unit = 'kg' and kg_per_load is null)
);

insert into fertilizer_master(user_id, name, name_ta, unit, kg_per_load, n_pct, p_pct, k_pct) values
  (null, 'Aatan Pulukkai (Goat manure)', 'ஆட்டான் புளுக்கை', 'load', 2000, 3, 1, 2),
  (null, 'Kozhi Eravu (Chicken manure)', 'கோழி எரவு', 'load', 2000, 4, 3, 2),
  (null, 'Panni Eravu (Pig manure)', 'பன்றி எரவு', 'load', 2000, 2.5, 2, 1.5),
  (null, 'Cow dung', 'மாட்டு சாணம்', 'load', 2000, 1, 0.5, 1),
  (null, 'Kuppa Manure', 'குப்பை மண்', 'load', 2000, 0.5, 0.2, 0.5),
  (null, 'Vermicompost', 'மண்புழு உரம்', 'load', 2000, 1.5, 1, 1),
  (null, 'Farm Yard Manure (FYM)', 'தொழு உரம்', 'load', 2000, 0.5, 0.2, 0.5),
  (null, 'Green Manure', 'பசுந்தாள் உரம்', 'load', 2000, 0.5, 0.1, 0.5);

-- 2. Applications: loads, price, cost, NPK snapshot, expense link
alter table fertilizer_applications
  add column loads numeric(8,2) check (loads is null or loads > 0),
  add column price_per_load numeric(12,2) check (price_per_load is null or price_per_load >= 0),
  add column cost numeric(12,2) check (cost is null or cost >= 0),
  add column n_pct numeric(5,2) check (n_pct between 0 and 100),
  add column p_pct numeric(5,2) check (p_pct between 0 and 100),
  add column k_pct numeric(5,2) check (k_pct between 0 and 100),
  add column expense_id uuid references expenses on delete set null;
create unique index fertilizer_applications_expense_idx on fertilizer_applications(expense_id) where expense_id is not null;

update fertilizer_applications a
set n_pct = m.n_pct, p_pct = m.p_pct, k_pct = m.k_pct
from fertilizer_master m where m.id = a.fertilizer_id;
alter table fertilizer_applications
  alter column n_pct set not null, alter column p_pct set not null, alter column k_pct set not null;

-- Policies: no update (applications are add/delete only); the expense link must be visible to the caller.
drop policy fertilizer_applications_owner on fertilizer_applications;
create policy fertilizer_applications_select on fertilizer_applications for select
  using (exists (select 1 from farms f where f.id = farm_id and f.user_id = (select auth.uid())));
create policy fertilizer_applications_delete on fertilizer_applications for delete
  using (exists (select 1 from farms f where f.id = farm_id and f.user_id = (select auth.uid())));
create policy fertilizer_applications_insert on fertilizer_applications for insert
  with check (
    exists (select 1 from farms f where f.id = farm_id and f.user_id = (select auth.uid()))
    -- the FK check bypasses RLS, so require the fertilizer and expense to be visible to the caller
    and exists (select 1 from fertilizer_master m where m.id = fertilizer_id)
    and (expense_id is null or exists (select 1 from expenses e where e.id = expense_id))
  );
revoke update on fertilizer_applications from authenticated;

-- Inserts always snapshot NPK % from the master and must keep cost and expense consistent.
create function fertilizer_applications_snapshot() returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_owner uuid;
begin
  select m.n_pct, m.p_pct, m.k_pct into new.n_pct, new.p_pct, new.k_pct
  from fertilizer_master m where m.id = new.fertilizer_id;

  if new.expense_id is null then
    if coalesce(new.cost, 0) <> 0 then
      raise exception 'a fertilizer cost needs its linked expense';
    end if;
    return new;
  end if;

  select user_id into v_owner from farms where id = new.farm_id;
  if not exists (
    select 1 from expenses e
    where e.id = new.expense_id and e.user_id = v_owner
      and e.category = 'fertilizer' and e.amount = new.cost
  )
  or (select count(*) from expense_shares s where s.expense_id = new.expense_id) <> 1
  or not exists (
    select 1 from expense_shares s
    where s.expense_id = new.expense_id and s.farm_id = new.farm_id and s.amount = new.cost
  )
  or exists (select 1 from fertilizer_applications a where a.expense_id = new.expense_id) then
    raise exception 'fertilizer expense does not match the application';
  end if;
  return new;
end $$;
create trigger fertilizer_applications_snapshot before insert on fertilizer_applications
  for each row execute function fertilizer_applications_snapshot();

-- 3. Farm NPK targets (grams per tree per year; null = default)
alter table farms
  add column npk_target_n_g numeric(8,2) check (npk_target_n_g is null or npk_target_n_g >= 0),
  add column npk_target_p_g numeric(8,2) check (npk_target_p_g is null or npk_target_p_g >= 0),
  add column npk_target_k_g numeric(8,2) check (npk_target_k_g is null or npk_target_k_g >= 0);

-- 4. Linked expense stays in sync with its application
create function expenses_guard_fertilizer() returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- nested calls (the application's after-delete trigger, FK cascades) are allowed
  if pg_trigger_depth() = 1 and exists (select 1 from fertilizer_applications where expense_id = old.id) then
    raise exception 'this expense comes from the fertilizer log — delete the application instead';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger expenses_guard_fertilizer before update or delete on expenses
  for each row execute function expenses_guard_fertilizer();

create function fertilizer_applications_delete_expense() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.expense_id is not null then
    delete from expenses
    where id = old.expense_id
      -- the farm row is already gone when a farm delete cascades here; fall back to the caller
      and user_id = coalesce((select f.user_id from farms f where f.id = old.farm_id), (select auth.uid()));
  end if;
  return old;
end $$;
create trigger fertilizer_applications_delete_expense after delete on fertilizer_applications
  for each row execute function fertilizer_applications_delete_expense();

-- Shares of a linked expense cannot be added or removed directly (updates are revoked in 0013).
create function expense_shares_guard_fertilizer() returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_expense uuid := case when tg_op = 'DELETE' then old.expense_id else new.expense_id end;
begin
  if pg_trigger_depth() = 1 and exists (select 1 from fertilizer_applications where expense_id = v_expense) then
    raise exception 'this expense comes from the fertilizer log — delete the application instead';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger expense_shares_guard_fertilizer before insert or delete on expense_shares
  for each row execute function expense_shares_guard_fertilizer();

-- 5. Save an application with its expense atomically
create function save_fertilizer_application(
  p_farm uuid, p_date date, p_fertilizer uuid, p_quantity_kg numeric,
  p_loads numeric, p_price_per_load numeric, p_cost numeric, p_notes text
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  m fertilizer_master%rowtype;
  v_kg numeric;
  v_loads numeric;
  v_price numeric;
  v_cost numeric;
  v_expense uuid;
  v_id uuid;
begin
  if not exists (select 1 from farms f where f.id = p_farm and f.user_id = (select auth.uid())) then
    raise exception 'farm not found';
  end if;
  select * into m from fertilizer_master where id = p_fertilizer;
  if not found then
    raise exception 'fertilizer not found';
  end if;

  if m.unit = 'load' then
    if p_loads is null or p_loads <= 0 or p_price_per_load is null or p_price_per_load < 0 then
      raise exception 'enter loads and price per load';
    end if;
    v_loads := round(p_loads, 2);
    v_price := round(p_price_per_load, 2);
    v_kg := round(v_loads * m.kg_per_load, 2);
    v_cost := round(v_loads * v_price, 2);
  else
    if p_quantity_kg is null or p_quantity_kg <= 0 then
      raise exception 'enter quantity in kg';
    end if;
    v_kg := round(p_quantity_kg, 2);
    v_cost := case when p_cost is null then null else round(p_cost, 2) end;
  end if;

  if v_cost is not null and v_cost > 0 then
    insert into expenses (date, category, amount, notes)
    values (p_date, 'fertilizer', v_cost,
      m.name || ' × ' || case when m.unit = 'load' then trim_scale(v_loads)::text || ' loads'
                              else trim_scale(v_kg)::text || ' kg' end)
    returning id into v_expense;
    insert into expense_shares (expense_id, farm_id, amount) values (v_expense, p_farm, v_cost);
  end if;

  insert into fertilizer_applications
    (farm_id, date, fertilizer_id, quantity_kg, notes, loads, price_per_load, cost, n_pct, p_pct, k_pct, expense_id)
  values (p_farm, p_date, p_fertilizer, v_kg, p_notes, v_loads, v_price, v_cost, m.n_pct, m.p_pct, m.k_pct, v_expense)
  returning id into v_id;

  return v_id;
end $$;

-- 6. NPK view uses the snapshot and carries cost (new columns appended)
create or replace view fertilizer_npk with (security_invoker = true) as
with x as (
  select a.id, a.farm_id, a.date, a.fertilizer_id, m.name as fertilizer_name, a.quantity_kg, a.notes,
    a.quantity_kg * a.n_pct / 100 as n_kg,
    a.quantity_kg * a.p_pct / 100 as p_kg,
    a.quantity_kg * a.k_pct / 100 as k_kg,
    tree_count_on(a.farm_id, a.date) as trees,
    f.acreage,
    m.unit, a.loads, a.cost
  from fertilizer_applications a
  join fertilizer_master m on m.id = a.fertilizer_id
  join farms f on f.id = a.farm_id
)
select id, farm_id, date, fertilizer_id, fertilizer_name, quantity_kg, notes, n_kg, p_kg, k_kg, trees,
  case when trees is null or trees = 0 then null else n_kg / trees end as n_per_tree_kg,
  case when trees is null or trees = 0 then null else p_kg / trees end as p_per_tree_kg,
  case when trees is null or trees = 0 then null else k_kg / trees end as k_per_tree_kg,
  case when acreage is null or acreage = 0 then null else n_kg / acreage end as n_per_acre_kg,
  case when acreage is null or acreage = 0 then null else p_kg / acreage end as p_per_acre_kg,
  case when acreage is null or acreage = 0 then null else k_kg / acreage end as k_per_acre_kg,
  unit, loads, cost,
  case when cost is null or n_kg + p_kg + k_kg = 0 then null
       else cost / (n_kg + p_kg + k_kg) end as cost_per_nutrient_kg
from x;

-- 7. Yearly NPK progress per active farm (targets default to 560/320/1200 g per tree)
create function npk_progress(p_year int)
returns table (
  farm_id uuid, farm_name text, trees int,
  target_n_kg numeric, target_p_kg numeric, target_k_kg numeric,
  applied_n_kg numeric, applied_p_kg numeric, applied_k_kg numeric
)
language sql stable
security invoker
set search_path = public
as $$
  with pe as (
    select least(make_date(p_year, 12, 31), (now() at time zone 'Asia/Kolkata')::date) as d
  ),
  base as (
    select f.id, f.name,
      coalesce(tree_count_on(f.id, (select d from pe)), 0) as trees,
      coalesce(f.npk_target_n_g, 560) as n_g,
      coalesce(f.npk_target_p_g, 320) as p_g,
      coalesce(f.npk_target_k_g, 1200) as k_g
    from farms f
    where f.active and f.user_id = (select auth.uid())
  )
  select b.id, b.name, b.trees,
    b.n_g * b.trees / 1000, b.p_g * b.trees / 1000, b.k_g * b.trees / 1000,
    coalesce(x.n, 0), coalesce(x.p, 0), coalesce(x.k, 0)
  from base b
  left join lateral (
    select sum(n.n_kg) as n, sum(n.p_kg) as p, sum(n.k_kg) as k
    from fertilizer_npk n
    where n.farm_id = b.id and extract(year from n.date) = p_year
  ) x on true
  order by b.name
$$;

-- 8. Grants
grant execute on function save_fertilizer_application(uuid, date, uuid, numeric, numeric, numeric, numeric, text),
  npk_progress(int) to authenticated, service_role;
