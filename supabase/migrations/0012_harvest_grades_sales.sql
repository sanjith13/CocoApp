-- Harvest grades (Large/Small) and separate sale records.
-- Sale rate is no longer a harvest attribute: it lives on `sales` (one per harvest, whole lot).

-- 1. Drop dependents, children first
drop function dashboard_kpis(uuid);
drop view production_seasonal;
drop view production_monthly;
drop view production_yearly;
drop view production_coverage;
drop view harvest_stats;
drop function estimated_revenue(uuid);

-- 2. Grade columns, copied from the legacy columns
alter table harvests
  add column large_mudi numeric(8,1) not null default 0,
  add column large_loose int not null default 0,
  add column small_mudi numeric(8,1) not null default 0,
  add column small_loose int not null default 0;

update harvests set
  large_mudi = coalesce(mudi_count, 0),
  large_loose = extra_nuts;

-- 3. Sales table
create table sales (
  id uuid primary key default gen_random_uuid(),
  harvest_id uuid not null unique references harvests on delete cascade,
  sale_date date not null,
  rate numeric(12,2) not null check (rate > 0),
  market_name text,
  buyer text,
  transport_cost numeric(12,2) not null default 0 check (transport_cost >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index sales_sale_date_idx on sales(sale_date);

create trigger sales_set_updated_at before update on sales
  for each row execute function set_updated_at();

alter table sales enable row level security;
create policy sales_owner on sales for all
  using (exists (
    select 1 from harvests h join farms f on f.id = h.farm_id
    where h.id = harvest_id and f.user_id = (select auth.uid())))
  with check (exists (
    select 1 from harvests h join farms f on f.id = h.farm_id
    where h.id = harvest_id and f.user_id = (select auth.uid())));

grant select, insert, update, delete on sales to authenticated, service_role;

-- 4. Move legacy sale rates into sales (sold on the harvest day, no transport)
insert into sales (harvest_id, sale_date, rate, market_name, transport_cost)
select h.id, h.harvest_date, h.sale_rate,
  (select m.market_name from market_rates m
   where m.harvest_id = h.id and m.source = 'harvest_form'
   order by m.created_at desc limit 1),
  0
from harvests h where h.sale_rate is not null;

-- Keep those market_rates rows: they are the only market history. Detach them from
-- the harvest and relabel as manual (after the sales insert, which reads their market_name).
update market_rates set source = 'manual', harvest_id = null where source = 'harvest_form';

-- 5. Drop legacy columns (also drops the old multi-column checks)
alter table harvests drop column coconut_count;
alter table harvests drop column revenue;
alter table harvests drop column sale_rate;
alter table harvests drop column mudi_count;
alter table harvests drop column extra_nuts;

-- 6. New checks and generated billable nut count
-- billable = round(large_mudi*200) + large_loose + round(small_mudi*100) + floor(small_loose/2)
alter table harvests
  add constraint harvests_grades_nonneg check (
    large_mudi >= 0 and large_loose >= 0 and small_mudi >= 0 and small_loose >= 0),
  add constraint harvests_method_shape check (
    (method = 'mudi' and weight_ton is null
      and round(large_mudi * 200) + large_loose + round(small_mudi * 100) + (small_loose / 2) > 0)
    or (method = 'ton' and weight_ton is not null and weight_ton > 0
      and large_mudi = 0 and large_loose = 0 and small_mudi = 0 and small_loose = 0)
  ),
  add column coconut_count int generated always as (
    case when method = 'mudi'
      then round(large_mudi * 200)::int + large_loose + round(small_mudi * 100)::int + (small_loose / 2)
    end
  ) stored;

-- 7. market_rates.source gains 'sale_form'
alter table market_rates drop constraint market_rates_source_check;
alter table market_rates add constraint market_rates_source_check
  check (source in ('manual', 'harvest_form', 'sale_form'));

-- 8. Date / method guards
create function sales_check_dates() returns trigger
language plpgsql
set search_path = public
as $$
declare hd date;
begin
  select harvest_date into hd from harvests where id = new.harvest_id;
  if hd is not null and new.sale_date < hd then
    raise exception 'sale date cannot be before the harvest date';
  end if;
  return new;
end $$;

create trigger sales_check_dates before insert or update on sales
  for each row execute function sales_check_dates();

create function harvests_guard_sale() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.method is distinct from old.method
     and exists (select 1 from sales where harvest_id = new.id) then
    raise exception 'delete the sale before changing the method';
  end if;
  if new.harvest_date is distinct from old.harvest_date
     and exists (select 1 from sales where harvest_id = new.id and sale_date < new.harvest_date) then
    raise exception 'harvest date cannot be after the sale date';
  end if;
  return new;
end $$;

create trigger harvests_guard_sale before update on harvests
  for each row execute function harvests_guard_sale();

-- 9. Recreate functions and views
-- Expected revenue for an unsold harvest at the latest matching rate (any market)
create function estimated_revenue(p_harvest uuid) returns numeric
language sql stable
set search_path = public
as $$
  select h.quantity * r.rate
  from (
    select hv.id, f.user_id,
      case when hv.method = 'mudi' then hv.coconut_count::numeric else hv.weight_ton end as quantity,
      case when hv.method = 'mudi' then 'whole_nut_per_nut' else 'dehusked_per_ton' end as rate_type
    from harvests hv join farms f on f.id = hv.farm_id
    where hv.id = p_harvest
  ) h
  join lateral (
    select m.rate from market_rates m
    where m.user_id = h.user_id and m.rate_type = h.rate_type
    order by m.date desc, m.created_at desc
    limit 1
  ) r on true
  where not exists (select 1 from sales s where s.harvest_id = p_harvest)
$$;

-- What the lot would have fetched at the latest market rate on/before the sale date
create function expected_at_sale(p_harvest uuid) returns numeric
language sql stable
set search_path = public
as $$
  select h.quantity * r.rate
  from (
    select hv.id, f.user_id, s.sale_date,
      case when hv.method = 'mudi' then hv.coconut_count::numeric else hv.weight_ton end as quantity,
      case when hv.method = 'mudi' then 'whole_nut_per_nut' else 'dehusked_per_ton' end as rate_type
    from harvests hv
    join farms f on f.id = hv.farm_id
    join sales s on s.harvest_id = hv.id
    where hv.id = p_harvest
  ) h
  join lateral (
    select m.rate from market_rates m
    where m.user_id = h.user_id and m.rate_type = h.rate_type and m.date <= h.sale_date
    order by m.date desc, m.created_at desc
    limit 1
  ) r on true
$$;

create view harvest_stats with (security_invoker = true) as
with base as (
  select h.*,
    case when h.method = 'mudi' then h.coconut_count::numeric else h.weight_ton end as quantity,
    case when h.method = 'mudi' then 'nuts' else 'ton' end as unit,
    tree_count_on(h.farm_id, h.harvest_date) as trees,
    s.id as sale_id,
    s.sale_date,
    s.rate as sale_rate,
    s.market_name as market_name_sold,
    s.buyer,
    s.transport_cost
  from harvests h
  left join sales s on s.harvest_id = h.id
),
lagged as (
  select b.*,
    lag(b.quantity) over (partition by b.farm_id, b.method order by b.harvest_date)
      as prev_same_method_quantity,
    lag(b.harvest_date) over (partition by b.farm_id order by b.harvest_date)
      as prev_any_date
  from base b
)
select l.*,
  case when l.trees is null or l.trees = 0 then null else l.quantity / l.trees end as per_tree,
  case when l.prev_same_method_quantity is null or l.prev_same_method_quantity = 0 then null
       else round((l.quantity - l.prev_same_method_quantity) / l.prev_same_method_quantity * 100, 2)
  end as change_pct,
  coalesce(l.prev_any_date, l.harvest_date - 45) as period_start,
  case when l.sale_id is null then null else l.quantity * l.sale_rate end as revenue,
  case when l.sale_id is null then null else l.quantity * l.sale_rate - l.transport_cost end as net_revenue,
  estimated_revenue(l.id) as estimated_revenue,
  expected_at_sale(l.id) as expected_at_sale
from lagged l;

create view production_monthly with (security_invoker = true) as
select farm_id, method,
  date_trunc('month', harvest_date)::date as month,
  sum(case when method = 'mudi' then coconut_count::numeric else weight_ton end) as quantity
from harvests
group by farm_id, method, date_trunc('month', harvest_date);

create view production_yearly with (security_invoker = true) as
select farm_id, method,
  extract(year from harvest_date)::int as year,
  sum(case when method = 'mudi' then coconut_count::numeric else weight_ton end) as quantity
from harvests
group by farm_id, method, extract(year from harvest_date);

create view production_seasonal with (security_invoker = true) as
select farm_id, method, cal_month,
  avg(quantity) as avg_quantity,
  count(*)::int as years
from (
  select farm_id, method, extract(month from month)::int as cal_month, quantity
  from production_monthly
) m
group by farm_id, method, cal_month;

create view production_coverage with (security_invoker = true) as
select farm_id, method,
  min(harvest_date) as first_date,
  max(harvest_date) as last_date,
  (count(distinct extract(month from harvest_date)))::int as cal_months
from harvests
group by farm_id, method;

-- Sales by sale month (cash basis)
create view sales_monthly with (security_invoker = true) as
select h.farm_id, h.method,
  date_trunc('month', s.sale_date)::date as month,
  sum(q.quantity * s.rate) as gross,
  sum(s.transport_cost) as transport,
  sum(q.quantity * s.rate - s.transport_cost) as net
from sales s
join harvests h on h.id = s.harvest_id
cross join lateral (
  select case when h.method = 'mudi' then h.coconut_count::numeric else h.weight_ton end as quantity
) q
group by h.farm_id, h.method, date_trunc('month', s.sale_date);

create function dashboard_kpis(p_farm uuid default null)
returns table (
  total_farms int, total_trees int,
  last_harvest_qty numeric, last_harvest_unit text, last_change_pct numeric,
  month_avg_temp numeric, month_class text,
  rate_whole_nut numeric, rate_dehusked numeric, rate_copra numeric,
  revenue_ytd numeric,
  month_class_month date
)
language sql stable
set search_path = public
as $$
  with today as (
    select (now() at time zone 'Asia/Kolkata')::date as d
  ),
  fs as (
    select f.id from farms f
    where f.active and (p_farm is null or f.id = p_farm)
  ),
  lh as (
    select s.quantity, s.unit, s.change_pct
    from harvest_stats s join fs on fs.id = s.farm_id
    order by s.harvest_date desc, s.created_at desc
    limit 1
  ),
  temp as (
    select avg(w.temp_mean) as t
    from weather_daily w join fs on fs.id = w.farm_id, today
    where w.date >= date_trunc('month', today.d)::date and w.date <= today.d
  ),
  cm as (
    select max(m.month) as month
    from weather_monthly m join fs on fs.id = m.farm_id, today
    where m.month < date_trunc('month', today.d)::date and m.climate_class is not null
  ),
  cls as (
    select m.climate_class, cm.month
    from weather_monthly m join fs on fs.id = m.farm_id join cm on cm.month = m.month
    where m.climate_class is not null
    group by m.climate_class, cm.month
    order by count(*) desc, m.climate_class
    limit 1
  ),
  rates as (
    select distinct on (r.rate_type) r.rate_type, r.rate
    from market_rates r
    order by r.rate_type, r.date desc, r.created_at desc
  ),
  rev as (
    select coalesce(sum(
      case when h.method = 'mudi' then h.coconut_count::numeric else h.weight_ton end * s.rate
      - s.transport_cost), 0) as total
    from sales s
    join harvests h on h.id = s.harvest_id
    join fs on fs.id = h.farm_id, today
    where extract(year from s.sale_date) = extract(year from today.d)
  )
  select
    (select count(*)::int from fs),
    (select coalesce(sum(tree_count_on(fs.id, today.d)), 0)::int from fs, today),
    (select quantity from lh),
    (select unit from lh),
    (select change_pct from lh),
    (select t from temp),
    (select climate_class from cls),
    (select rate from rates where rate_type = 'whole_nut_per_nut'),
    (select rate from rates where rate_type = 'dehusked_per_ton'),
    (select rate from rates where rate_type = 'copra_per_kg'),
    (select total from rev),
    (select month from cls)
$$;

-- 10. Grants (dropped views lose theirs)
grant select on harvest_stats, production_monthly, production_yearly, production_seasonal,
  production_coverage, sales_monthly to authenticated, service_role;
grant select on harvest_stats, production_monthly, production_yearly, production_seasonal,
  production_coverage to anon;
grant execute on function estimated_revenue(uuid), expected_at_sale(uuid), dashboard_kpis(uuid)
  to authenticated, service_role;
