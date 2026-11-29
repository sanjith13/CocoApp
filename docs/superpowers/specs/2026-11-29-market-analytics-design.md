# Market Analytics & Agmarknet Fetch — Design (Phase 2, piece 4)

Date: 2026-11-29 · Status: approved in conversation ("looks fine, build the fetch and show what it finds")
Source: `C:\Users\Sanjith.M\Downloads\CocoAppPhase2.txt` — "Market Analytics Enhancement", "Live Market Price
Intelligence Module" (Agmarknet section), plus owner input: dashboard yearly average **selling** rate, plain mean,
per nut and per ton separately.

## Intent

The owner looks at market rates to decide **whether to sell a held lot now or wait**. The market view should answer
that at a glance: today's rate against recent and yearly averages, the seasonal pattern, and what the unsold lots are
worth now versus at the average. Daily government mandi prices (Agmarknet) add a dense price signal the owner's
occasional manual Kangayam entries can't give.

## Goals

1. **Sell-or-hold card** (Market page top, and dashboard Market tab): unsold lots (count, quantity, farms); today's
   rate vs 30-day and year average (▲/▼ %); value of unsold lots at latest rate and at year average; seasonal hint.
2. **Rate KPIs** per rate type from the owner's `market_rates`: latest, 7-day avg, 30-day avg, year avg, high, low
   (over the selected year).
3. **Your average selling rate** (dashboard Market tab KPI): plain mean of `sales.rate` for sales in the selected
   year, per nut (mudi harvests) and per ton (ton harvests) separately; never combined.
4. **Trends**: existing weekly/monthly charts kept; add monthly high/low band (min/max per month) and a seasonal
   chart (average rate by calendar month across years with "needs 12+ months of data" note when thin).
5. **Agmarknet daily fetch**: Vercel cron daily 18:00 IST (`30 12 * * *` UTC) calling data.gov.in resource
   `9ef84268-d588-465a-a308-a864a43d0070` with `AGMARKNET_API_KEY`, filtered state = Tamil Nadu and commodities
   Coconut, Copra, Coconut Seed, Tender Coconut (whatever exists — store what comes back). Pages through results.
   Stores rows in a new `mandi_prices` table (shared, read-only to users). No key ⇒ the job returns
   `{ skipped: 'AGMARKNET_API_KEY not set' }` and the UI shows "Agmarknet key not set — add it in Vercel settings".
6. **Mandi panel** on the Market page: latest price per Tamil Nadu market and commodity (min / max / modal in
   ₹/quintal, arrival date), a modal-price trend chart per commodity, and a list of the markets found so far (answers
   "does Agmarknet cover my area?").

## Non-goals

- Coconut Development Board scraping (fragile HTML; deferred).
- Community husk rates, husk/mudi rate types, revenue forecast engine, automatic sell recommendation.
- Converting mandi ₹/quintal into per-nut equivalents (weight per nut varies; shown as-is with unit).
- Backfilling Agmarknet history (the dataset only serves recent days; history accumulates daily).

## Anti-goals

- Mandi prices must never feed `market_rates`, expected revenue, or the owner's averages.
- The API key never appears in client code, logs, or the database.

## Approaches

One sensible way (Claude's call, stated to owner): Vercel cron like the existing weather job; separate
`mandi_prices` table. GitHub Actions (Phase 2 suggestion) dropped — the app already runs crons and holds secrets on
Vercel; a second scheduler adds nothing.

## Data model (migration `0015_market_analytics.sql`)

```
mandi_prices (
  id uuid pk,
  arrival_date date not null,
  state text not null, district text not null, market text not null,
  commodity text not null, variety text not null default '', grade text not null default '',
  min_price numeric(12,2), max_price numeric(12,2), modal_price numeric(12,2),   -- ₹ per quintal
  fetched_at timestamptz not null default now(),
  unique (arrival_date, state, district, market, commodity, variety, grade)
)
```
- RLS: select for `authenticated`; no insert/update/delete for users. Writes via service role (cron) with upsert on
  the unique key (re-fetching the same day is idempotent).
- Views: `market_rate_monthly_range(user_id, rate_type, month, min_rate, max_rate, avg_rate)`;
  `market_rate_seasonal(user_id, rate_type, cal_month, avg_rate, months)`; `mandi_latest` (latest row per market +
  commodity + variety).
- Function `market_kpis(p_year int)` → per rate_type for the caller: latest_rate, latest_date, avg_7d, avg_30d,
  avg_year, high_year, low_year (7/30-day windows end today IST; year = selected year).
- Function `selling_rate_avg(p_year int)` → (avg_per_nut, sales_per_nut, avg_per_ton, sales_per_ton) from the caller's
  sales (plain mean of `sales.rate`, split by harvest method).
- Unsold-lots value uses existing `harvest_stats.estimated_revenue` (latest rate) and quantity × year-average rate.

## UI

### Market page (top)
```
Sell or hold                                    Year: 2026 ▾
Unsold: 2 lots · 17,015 nuts · 3.2 t
Whole nut  latest ₹21 (22 Nov)  30-day ₹22.4 ▼6%   year ₹24.1 ▼13%   high ₹32.5  low ₹18
Value now ₹3,57,315 · at year average ₹4,10,061
Seasonal: Jan–Mar ran 12% above the yearly average  (needs 12+ months of data)
```
Then KPI table per rate type, existing charts, the new monthly high/low band, the seasonal chart, and the
**Agmarknet** card (markets found, latest prices, trend; or the "key not set" / "no data yet" state).

### Dashboard → Market tab
- Adds KPI cards: "Your avg selling rate" ₹/nut and ₹/ton (with sale counts) for the selected year, plus the
  sell-or-hold summary line.

All strings via `T`/`useT` with Tamil.

## Agmarknet client

- `src/lib/agmarknet/client.ts`: `fetchMandiPrices({ apiKey, state, commodity, offset, limit })` → typed rows; parses
  `records[]` fields `state, district, market, commodity, variety, grade, arrival_date (dd/mm/yyyy), min_price,
  max_price, modal_price` (strings → numbers; bad rows skipped and counted). Pages with `offset/limit` until fewer than
  `limit` rows or a 2,000-row safety cap. Timeouts 20 s per call; retries once.
- `src/lib/agmarknet/ingest.ts`: loops commodities, upserts via the service client, returns
  `{ fetched, upserted, skipped, commodities: {name: count}, errors }`.
- Route `src/app/api/cron/agmarknet/route.ts`: same `CRON_SECRET` bearer check as weather; `vercel.json` adds the
  cron. Corporate TLS note: local runs need `--use-system-ca` (already in `npm run dev`).
- Tests: parser/pagination with fixture JSON (no network), ingest with a fake service client, route auth.

## Constraints

- Vercel Hobby: daily crons only; `maxDuration` ≤ 300 s.
- Key in Vercel env `AGMARKNET_API_KEY` (owner registers at data.gov.in; never pasted in chat).
- RLS, invoker functions, pinned search_path. Vitest + PGlite TDD; existing tests green.
- Owner pre-approved applying via Supabase MCP and pushing main. Backups not needed (new table only), but
  views/functions added only — no destructive change.

## Calls made after builder check (Claude's; owner may correct)

- "Value at year average" uses the owner's `market_rates` year average for the matching rate type
  (`whole_nut_per_nut` for mudi lots, `dehusked_per_ton` for ton lots) — not the owner's own selling average, which is
  a separate KPI.
- Sell-or-hold card shows one line per rate type that has unsold lots; with no unsold lots it shows whole nut and
  dehusked lines where data exists. Copra appears only in the KPI table.
- Seasonal hint rule: needs ≥ 12 distinct months of data for the rate type. Compute each calendar month's average
  (across years) vs the all-data average; find the best and worst contiguous 3-month windows (wrapping Dec→Jan) by mean
  deviation; show "best: Jan–Mar +12%" when ≥ +5% and "weakest: Jul–Sep −9%" when ≤ −5%. Pure TS helper, unit-tested.
- Agmarknet request: `filters[state]=Tamil Nadu`, `filters[commodity]=<name>` per commodity. Zero rows is a normal
  result (reported in the job output and shown as "no data yet"), not a failure; only HTTP/parse failures count as errors.
- 7-day and 30-day windows always end today (IST). When a past year is selected, the sell-or-hold card is hidden and the
  KPI table shows only year average / high / low for that year.
- Monthly range and seasonal views are merged across markets per rate type (no market_name in either).
- Vercel Hobby crons run within the scheduled hour; "around 6 PM IST" is acceptable.

## Left to the builder

Chart component choices, exact view column order, Agmarknet field-name tolerance (case variants).
