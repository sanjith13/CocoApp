-- Market analytics: owner rate ranges/seasonality/KPIs, average selling rate, and shared Agmarknet mandi prices.
-- Additive only. Mandi prices (₹ per quintal) are a separate signal and never feed market_rates.

-- 1. Monthly low/high band per rate type (merged across markets)
create view market_rate_monthly_range with (security_invoker = true) as
select user_id, rate_type,
  date_trunc('month', date)::date as month,
  min(rate) as min_rate,
  max(rate) as max_rate,
  avg(rate) as avg_rate
from market_rates
group by user_id, rate_type, date_trunc('month', date);

-- 2. Seasonal pattern: mean of the monthly averages per calendar month; months = distinct year-months of data
create view market_rate_seasonal with (security_invoker = true) as
select user_id, rate_type, cal_month,
  avg(avg_rate) as avg_rate,
  count(*)::int as months
from (
  select user_id, rate_type, month, avg_rate, extract(month from month)::int as cal_month
  from market_rate_monthly_range
) m
group by user_id, rate_type, cal_month;

-- 3. Agmarknet mandi prices (shared, read-only to users; the cron writes with the service role)
create table mandi_prices (
  id uuid primary key default gen_random_uuid(),
  arrival_date date not null,
  state text not null,
  district text not null,
  market text not null,
  commodity text not null,
  variety text not null default '',
  grade text not null default '',
  min_price numeric(12,2),
  max_price numeric(12,2),
  modal_price numeric(12,2),
  fetched_at timestamptz not null default now(),
  unique (arrival_date, state, district, market, commodity, variety, grade)
);
create index mandi_prices_commodity_date_idx on mandi_prices(commodity, arrival_date desc);

alter table mandi_prices enable row level security;
create policy mandi_prices_select on mandi_prices for select to authenticated using (true);
revoke all on mandi_prices from anon, authenticated;
grant select on mandi_prices to authenticated;
grant all on mandi_prices to service_role;

create view mandi_latest with (security_invoker = true) as
select distinct on (state, district, market, commodity, variety, grade)
  state, district, market, commodity, variety, grade,
  arrival_date, min_price, max_price, modal_price, fetched_at
from mandi_prices
order by state, district, market, commodity, variety, grade, arrival_date desc, fetched_at desc;
grant select on mandi_latest to authenticated;
grant all on mandi_latest to service_role;

-- 4. Rate KPIs per rate type for the caller. 7/30-day windows end p_today (IST today by default);
-- year figures cover p_year.
create function market_kpis(p_year int, p_today date default (now() at time zone 'Asia/Kolkata')::date)
returns table (
  rate_type text, latest_rate numeric, latest_date date,
  avg_7d numeric, avg_30d numeric, avg_year numeric, high_year numeric, low_year numeric
)
language sql stable
security invoker
set search_path = public
as $$
  select t.rate_type,
    (select r.rate from market_rates r
       where r.user_id = (select auth.uid()) and r.rate_type = t.rate_type
       order by r.date desc, r.created_at desc limit 1),
    (select max(r.date) from market_rates r
       where r.user_id = (select auth.uid()) and r.rate_type = t.rate_type),
    avg(m.rate) filter (where m.date between p_today - 6 and p_today),
    avg(m.rate) filter (where m.date between p_today - 29 and p_today),
    avg(m.rate) filter (where m.date >= make_date(p_year, 1, 1) and m.date < make_date(p_year + 1, 1, 1)),
    max(m.rate) filter (where m.date >= make_date(p_year, 1, 1) and m.date < make_date(p_year + 1, 1, 1)),
    min(m.rate) filter (where m.date >= make_date(p_year, 1, 1) and m.date < make_date(p_year + 1, 1, 1))
  from (
    select distinct r.rate_type from market_rates r where r.user_id = (select auth.uid())
  ) t
  join market_rates m on m.user_id = (select auth.uid()) and m.rate_type = t.rate_type
  group by t.rate_type
  order by t.rate_type
$$;

-- 5. Plain mean of the caller's sale rates in a year, per nut (mudi) and per ton separately
create function selling_rate_avg(p_year int, p_farm uuid default null)
returns table (avg_per_nut numeric, sales_per_nut int, avg_per_ton numeric, sales_per_ton int)
language sql stable
security invoker
set search_path = public
as $$
  select
    avg(s.rate) filter (where h.method = 'mudi'),
    (count(*) filter (where h.method = 'mudi'))::int,
    avg(s.rate) filter (where h.method = 'ton'),
    (count(*) filter (where h.method = 'ton'))::int
  from sales s
  join harvests h on h.id = s.harvest_id
  join farms f on f.id = h.farm_id
  where f.user_id = (select auth.uid())
    and (p_farm is null or h.farm_id = p_farm)
    and s.sale_date >= make_date(p_year, 1, 1) and s.sale_date < make_date(p_year + 1, 1, 1)
$$;

grant select on market_rate_monthly_range, market_rate_seasonal to authenticated, service_role;
grant execute on function market_kpis(int, date), selling_rate_avg(int, uuid) to authenticated, service_role;
revoke execute on function market_kpis(int, date), selling_rate_avg(int, uuid) from public, anon;
revoke all on market_rate_monthly_range, market_rate_seasonal, mandi_latest from anon;
