# Market Analytics & Agmarknet Fetch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sell-or-hold market view, rate KPIs and seasonality, the owner's average selling rate, and a daily Agmarknet mandi-price fetch.

**Architecture:** Migration 0015 adds a shared read-only `mandi_prices` table plus per-user market views/functions. A Vercel cron route fetches data.gov.in daily with the service client. Pure TS helpers compute the seasonal hint and sell-or-hold figures; Server Components render.

**Tech Stack:** Next.js 16, Supabase Postgres + RLS, Vercel Cron, zod v4, Recharts, Vitest + PGlite.

**Spec:** `docs/superpowers/specs/2026-11-29-market-analytics-design.md`

## Global Constraints

- Mandi prices (₹/quintal) never feed `market_rates`, expected revenue or user averages.
- `AGMARKNET_API_KEY` only read server-side; never logged or stored. Missing ⇒ `{ skipped: 'AGMARKNET_API_KEY not set' }`.
- data.gov.in resource `9ef84268-d588-465a-a308-a864a43d0070`; filters `filters[state]=Tamil Nadu`, `filters[commodity]` ∈ Coconut, Copra, Coconut Seed, Tender Coconut; paging offset/limit, safety cap 2,000 rows per commodity; 20 s timeout, 1 retry.
- Cron `/api/cron/agmarknet` schedule `30 12 * * *` (≈ 18:00 IST), `CRON_SECRET` bearer like weather, `maxDuration` 300.
- 7/30-day windows end today IST; past year selected ⇒ sell-or-hold card hidden.
- Year average for unsold-lot value = owner's `market_rates` year average of the matching rate type.
- Selling-rate average = plain mean of `sales.rate` in the year, per nut (mudi) and per ton separately.
- Seasonal hint: ≥ 12 distinct months; best/worst contiguous 3-month windows (wrapping) by mean deviation from the all-data average; show best when ≥ +5 %, worst when ≤ −5 %.
- RLS everywhere, security_invoker views, invoker functions with pinned search_path. Strings via T/useT + Tamil.

## Review Focus

1. API key leaking into an error message or response (Task 2 test: error text never contains the key).
2. Malformed Agmarknet rows (non-numeric price, bad date) skipped, not crashing the job (Task 2 test).
3. Re-running the cron the same day doesn't duplicate rows (Task 1/2 upsert test).
4. Seasonal hint with < 12 months returns null (Task 3 test).
5. No unsold lots / no rates ⇒ card renders an empty state, not NaN (Task 3/4).

---

### Task 1: Migration 0015

**Files:** Create `supabase/migrations/0015_market_analytics.sql`, `tests/db/market.test.ts`.

**Produces:** table `mandi_prices` (spec columns + unique key; RLS select for authenticated; no user writes; grant select to authenticated, all to service_role); views `market_rate_monthly_range(user_id, rate_type, month, min_rate, max_rate, avg_rate)`, `market_rate_seasonal(user_id, rate_type, cal_month int, avg_rate, months int)`, `mandi_latest` (latest per market+commodity+variety); functions `market_kpis(p_year int) returns table(rate_type text, latest_rate numeric, latest_date date, avg_7d numeric, avg_30d numeric, avg_year numeric, high_year numeric, low_year numeric)` and `selling_rate_avg(p_year int) returns table(avg_per_nut numeric, sales_per_nut int, avg_per_ton numeric, sales_per_ton int)`.

- [ ] Failing tests: KPIs over seeded rates (7/30-day windows relative to a fixed "today" — make today injectable via an optional `p_today date default (now() at time zone 'Asia/Kolkata')::date` parameter); year high/low; other user's rates invisible; selling_rate_avg split by method; monthly range min/max; seasonal months count; mandi_prices user insert denied, select allowed; upsert on unique key idempotent (as service).
- [ ] Implement, `npx vitest run tests/db`, `npm test`. Commit `feat(db): market analytics views and mandi prices (0015)`.

### Task 2: Agmarknet client, ingest, cron route

**Files:** Create `src/lib/agmarknet/client.ts`, `src/lib/agmarknet/ingest.ts`, `src/app/api/cron/agmarknet/route.ts`, `tests/fixtures/agmarknet-page.json`, `tests/unit/agmarknet.test.ts`; modify `vercel.json`.

**Produces:** `parseRecords(json: unknown): { rows: MandiRow[]; skipped: number }`; `fetchMandiPrices(opts: { apiKey: string; commodity: string; fetchImpl?: typeof fetch }): Promise<{ rows: MandiRow[]; skipped: number }>` (paging); `ingestAgmarknet(deps?: { apiKey?: string; fetchImpl?; admin? }): Promise<{ skipped?: string; fetched: number; upserted: number; invalid: number; commodities: Record<string, number>; errors: string[] }>`. `MandiRow` = table columns minus id/fetched_at; arrival_date parsed from `dd/mm/yyyy` to ISO.

- [ ] Failing tests: parse fixture (field-name case variants, numeric strings, bad rows skipped); paging stops when page < limit and at cap; error messages scrub the key; no key ⇒ skipped; upsert called with onConflict on the unique columns; route 401 without bearer, 200 with.
- [ ] Implement; `npm test`, lint, tsc. Commit `feat: Agmarknet daily mandi price fetch`.

### Task 3: Domain helpers

**Files:** Create `src/lib/domain/market.ts`, `tests/unit/market-domain.test.ts`.

**Produces:** `seasonalHint(rows: { cal_month: number; avg_rate: number; months: number }[], overallAvg: number, distinctMonths: number): { best?: { from: number; to: number; pct: number }; worst?: {...} } | null`; `pctVs(current: number|null, ref: number|null): number|null`; `unsoldSummary(rows: { method: 'mudi'|'ton'; quantity: number; estimated_revenue: number|null; farm_name: string }[], yearAvg: { whole_nut_per_nut: number|null; dehusked_per_ton: number|null }) → { lots, nuts, tons, valueNow, valueAtYearAvg }` (null-safe); `monthRangeLabel(from,to)` ('Jan–Mar', wraps 'Nov–Jan').
- [ ] TDD; commit `feat: market domain helpers`.

### Task 4: UI

**Files:** `src/app/(app)/market/page.tsx`, new `src/components/market/SellOrHold.tsx`, `src/components/market/MandiCard.tsx`, `src/components/market/RateKpis.tsx`, charts as needed; `src/components/dashboard/panels.tsx` MarketPanel (selling-rate KPI cards + sell-or-hold line); `src/app/(app)/dashboard/page.tsx` (year param for market tab); `src/lib/i18n/dict.ts`.

Per spec UI sections and Calls. Agmarknet card states: key not set (server checks `!!process.env.AGMARKNET_API_KEY`), no data yet, data (markets found list, latest table, modal trend per commodity).
- [ ] Implement; `npm test`, lint, tsc, build. Commit `feat: sell-or-hold market view and Agmarknet card`.

### Task 5: Apply, push, verify

- [ ] Full tests/lint/build. `apply_migration 0015_market_analytics`; verify functions run (`select * from market_kpis(2026)` as owner context may be empty under service — check objects exist), advisors.
- [ ] Merge, push, Vercel success, Postgres logs. Follow-ups + memory. Tell owner to add `AGMARKNET_API_KEY` in Vercel and how to trigger the first run.
