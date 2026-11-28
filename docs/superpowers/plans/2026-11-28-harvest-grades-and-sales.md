# Harvest Grades & Sale Entry Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Large/Small grades on mudi harvests and a separate one-per-harvest `sales` record, with revenue/profit read from sales.

**Architecture:** One migration (`0012`) reshapes `harvests`, adds `sales`, moves legacy sale rates, and rebuilds every
dependent view/function so Postgres stays the source of truth. TS mirrors the billable-nut formula for live preview only.
Server actions write harvest + optional same-day sale + optional market-rate observation; harvest page records sales later.

**Tech Stack:** Next.js 16 App Router (Server Actions, `cacheComponents`), Supabase Postgres + RLS, zod v4, Vitest + PGlite, Tailwind v4 / shadcn.

**Spec:** `docs/superpowers/specs/2026-11-28-harvest-grades-and-sales-design.md`

## Global Constraints

- Billable nuts: `round(large_mudi*200) + large_loose + round(small_mudi*100) + floor(small_loose/2)`.
- Mudi counts: `numeric(8,1)`, steps of 0.5 (existing rule). Loose nuts: int 0..199 for each grade.
- Ton method: all four grade fields 0; `weight_ton` > 0, max 3 decimals (existing rule).
- One sale per harvest (`unique(harvest_id)`), whole lot. `sale_date >= harvest_date`.
- Rate unit follows method: per nut (mudi) / per ton (ton). Gross = quantity × rate; net = gross − transport_cost.
- Sale rate never written to `market_rates`. Optional "Today's market rate" writes a `market_rates` row
  (`source` `'harvest_form'` or `'sale_form'`, linked `harvest_id`).
- Date bases: production by `harvest_date`; revenue, `revenue_ytd`, profit by `sale_date`.
- Expected revenue (unsold) = quantity × latest rate of matching type, any market. Expected-at-sale (sold) = quantity ×
  latest rate on/before `sale_date`; null if none.
- Method change blocked while sale exists; harvest_date may not move after sale_date (DB triggers).
- RLS on every table, `security_invoker` views, `set search_path = public`, `(select auth.uid())` in policies, grants as `0009`.
- All new UI strings go through `T`/`useT` with Tamil entries in `src/lib/i18n/dict.ts`.
- Node in this environment needs `--use-system-ca` for network calls (already in `npm run dev`).

## Review Focus

1. Editing an old harvest (migrated: large only, small 0) must load into the new form with correct values and resave unchanged.
2. Unchecking "Sold today" on edit of a harvest that already has a sale must NOT silently delete the sale — the harvest
   form only creates a sale on insert; editing/removing a sale happens on the harvest page. (Task 3 test.)
3. Sale date before harvest date, or editing harvest date past sale date → friendly field error, not a raw Postgres message. (Task 1 + Task 3 tests.)
4. Small loose nuts odd count (e.g. 15 → 7 billable): TS preview and SQL must agree. (Task 1 + Task 2 tests with 15.)
5. Old report snapshots (no `grades`/`sale` keys) still render on `/reports/[id]`. (Task 6 test.)

---

### Task 1: Migration 0012 — schema, data move, triggers, views

**Files:**
- Create: `supabase/migrations/0012_harvest_grades_sales.sql`
- Modify: `tests/db/harvest.test.ts`, `tests/db/dashboard.test.ts`, `tests/db/reports.test.ts`, `tests/db/expenses.test.ts` (helpers insert new columns / sales)
- Create: `tests/db/sales.test.ts`

**Interfaces:**
- Produces (tables): `harvests(large_mudi numeric(8,1) default 0, large_loose int default 0, small_mudi numeric(8,1) default 0, small_loose int default 0, coconut_count int generated = billable nuts | null for ton)`; columns `mudi_count, extra_nuts, sale_rate, revenue` removed.
  `sales(id, harvest_id unique fk cascade, sale_date, rate, market_name, buyer, transport_cost default 0, notes, created_at, updated_at)`.
  `market_rates.source` check adds `'sale_form'`.
- Produces (views/functions, all security_invoker / search_path pinned):
  - `estimated_revenue(p_harvest uuid) returns numeric` — null when a sale exists.
  - `expected_at_sale(p_harvest uuid) returns numeric` — latest matching rate with `date <= sale_date`; null if unsold or none.
  - `harvest_stats` — existing columns, plus `sale_id, sale_date, sale_rate, market_name_sold, buyer, transport_cost, revenue (gross, null if unsold), net_revenue, estimated_revenue, expected_at_sale`.
  - `sales_monthly(farm_id, method, month, gross, transport, net)` grouped by `date_trunc('month', sale_date)`.
  - `production_monthly`, `production_yearly`, `production_seasonal`, `production_coverage` recreated; `revenue` column removed from production views.
  - `dashboard_kpis` — `revenue_ytd` = Σ net of sales with `sale_date` in current IST year.

- [ ] **Step 1: Write failing DB tests in `tests/db/sales.test.ts`**

```ts
test('billable nuts mixes grades', ...)            // large 80 + 15 loose, small 10 → coconut_count 17015
test('odd small loose rounds down', ...)           // small 0.5 mudi + 15 loose → 50 + 7 = 57
test('ton harvest rejects grade fields', ...)      // method ton, large_mudi 1 → check violation
test('mudi harvest needs some nuts', ...)          // all grade fields 0 → check violation
test('one sale per harvest', ...)                  // second insert → 23505
test('sale before harvest date rejected', ...)     // sale_date harvest-1 → error message contains 'sale date'
test('harvest date cannot pass sale date', ...)    // update harvest_date > sale_date → error contains 'sale date'
test('method change blocked while sold', ...)      // update method → error contains 'delete the sale'
test('stats: unsold has estimate, sold has revenue', ...)
  // rate 12 whole_nut_per_nut on D; harvest 10 large mudi unsold → estimated_revenue 24000, revenue null
  // add sale rate 15 transport 500 → revenue 30000, net_revenue 29500, estimated_revenue null, expected_at_sale 24000
test('expected_at_sale null when no rate on/before sale date', ...)
test('sales_monthly groups by sale date', ...)     // harvest Jan 30, sale Feb 3 → row month 2026-02-01
test('revenue_ytd uses net and sale year', ...)
test('RLS: other user cannot read or insert sale', ...)
```
Migration-of-data test: in `sales.test.ts`, use the harness to apply migrations `0001..0011`, insert a legacy harvest
(`mudi_count 10, extra_nuts 5, sale_rate 14`) plus a `harvest_form` market rate, then apply `0012`; assert
`large_mudi 10, large_loose 5, coconut_count 2005`, one sale `(sale_date = harvest_date, rate 14, transport 0)`, and the
market rate row is gone. If the harness has no partial-apply helper, add `createTestDb({ upTo?: string })` to `tests/db/harness.ts`.

- [ ] **Step 2: Run** `npx vitest run tests/db/sales.test.ts` — expected FAIL (no `sales` table).

- [ ] **Step 3: Write `0012_harvest_grades_sales.sql`.** Order: drop dependent views/functions (`dashboard_kpis`,
  `production_seasonal`, `production_monthly`, `production_yearly`, `production_coverage`, `harvest_stats`,
  `estimated_revenue`, plus any other dependents found with `grep -n "harvests" supabase/migrations`) → add grade columns
  → copy `mudi_count/extra_nuts` → create `sales` (+ RLS, grants, updated_at trigger, index) → insert sales from
  `sale_rate` → delete `market_rates where source='harvest_form'` → drop old columns and checks → add new checks and
  generated `coconut_count` → widen `market_rates.source` check → triggers → recreate views/functions → grants.
  Trigger messages (Task 3 maps them to fields): `'sale date cannot be before the harvest date'`,
  `'harvest date cannot be after the sale date'`, `'delete the sale before changing the method'`.

- [ ] **Step 4: Update existing DB test helpers** (`addHarvest` etc.) to insert `large_mudi/large_loose` and a `sales`
  row when a rate is given; keep assertions' meaning. Run `npx vitest run tests/db` — expected all PASS.

- [ ] **Step 5: Commit** `feat(db): harvest grades and sales table (0012)`

---

### Task 2: Domain + validation

**Files:**
- Modify: `src/lib/domain/harvest.ts`, `src/lib/validation/harvest.ts`
- Create: `src/lib/validation/sale.ts`
- Test: `tests/unit/domain.test.ts`, `tests/unit/harvest-validation.test.ts`, create `tests/unit/sale-validation.test.ts`

**Interfaces:**
- Produces:
  - `type Grades = { largeMudi: number; largeLoose: number; smallMudi: number; smallLoose: number }`
  - `billableNuts(g: Grades): number` (replaces `nutsFromMudi`; remove old export and update callers)
  - `previewSale(method: 'mudi'|'ton', qty: number, rate: number|null, transport: number): { gross: number; net: number } | null` — `qty` = billable nuts or tons.
  - `harvestSchema` fields: `farm_id, harvest_date, method, large_mudi, large_loose, small_mudi, small_loose, weight_ton, notes, sold_today (checkbox), sale (fields below, required when sold_today), market_name, market_rate (optional pair)`.
  - `saleSchema` fields: `harvest_id, sale_date, rate (>0), market_name?, buyer?, transport_cost (>=0, default 0), notes?, today_market_name?, today_market_rate?`.
  - `buildHarvestWrites(input) → { harvest: HarvestRow; sale: SaleRow | null; marketRate: MarketRateRow | null }`
  - `buildSaleWrites(input, method) → { sale: SaleRow; marketRate: MarketRateRow | null }`
  - `HarvestRow` = grade columns + `weight_ton, farm_id, harvest_date, method, notes`. `SaleRow` = sales columns minus id/harvest_id where unknown.
  - `MarketRateRow.source: 'harvest_form' | 'sale_form'`; `rate_type` by method; `date` = harvest_date or sale_date.

- [ ] **Step 1: Failing tests**
  - `billableNuts({80,15,10,0}) === 17015`; `billableNuts({0,0,0.5,15}) === 57`.
  - `previewSale('mudi', 17015, 15, 500)` → `{ gross: 255225, net: 254725 }`; rate null → null.
  - harvest: mudi with all grades blank → error on `large_mudi` "Enter Large or Small mudi"; `small_loose 200` → error "Must be under 200"; ton with `small_mudi 1` → error; `sold_today=on` without rate → error on `sale_rate`.
  - harvest: `sold_today` + sale date before harvest date → error on `sale_date`.
  - market pair: rate without market name → error on `market_name`; neither → `marketRate null`.
  - sale: `transport_cost` blank → 0; negative → error.
  - `buildHarvestWrites`: sale rate 15 never appears in `marketRate`; `market_rate 13, market_name 'Kangayam'` → marketRate rate 13 source `'harvest_form'`.
- [ ] **Step 2: Run** `npx vitest run tests/unit` — FAIL.
- [ ] **Step 3: Implement.** Field names in forms: `sale_date, sale_rate, sale_market_name, buyer, transport_cost, sale_notes` (harvest form, prefixed to avoid clashing with market fields) and `market_name, market_rate` for today's market rate.
- [ ] **Step 4: Run** `npx vitest run tests/unit` — PASS. `npx tsc --noEmit` errors only in files Tasks 3–6 own.
- [ ] **Step 5: Commit** `feat: grade and sale validation`

---

### Task 3: Server actions

**Files:**
- Modify: `src/app/(app)/harvests/actions.ts`
- Create: `src/app/(app)/harvests/[id]/sale-actions.ts`
- Test: `tests/unit/harvest-actions.test.ts`, create `tests/unit/sale-actions.test.ts`

**Interfaces:**
- Consumes: Task 2 builders/schemas.
- Produces:
  - `saveHarvest(prev, form)` — same signature/result type. Insert: harvest, then sale if `sold_today`, then market rate if given. Edit: updates harvest only; never creates/deletes a sale; market-rate row (`source='harvest_form'`, this harvest) upserted/removed as today.
  - `saveSale(prev: SaleActionResult|null, form: FormData): Promise<SaleActionResult>` — upsert by `harvest_id`; market row `source='sale_form'` upsert/remove; regenerate reports `{ harvestId }`; revalidate `/harvests`, `/harvests/[id]`, `/dashboard`, `/expenses`, `/reports`; redirect `/harvests/[id]`.
  - `deleteSale(harvestId: string): Promise<SaleActionResult>` — deletes sale and its `sale_form` market row; regenerate reports; redirect `/harvests/[id]`.
  - `type SaleActionResult = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string[]> }`
  - Trigger message mapping helper `dbFieldError(message): { field: string; text: string } | null` — maps the three Task 1 messages to `sale_date`, `harvest_date`, `method`.

- [ ] **Step 1: Failing tests** (mock pattern of existing `harvest-actions.test.ts`)
  - insert with `sold_today=on` → `sales.insert` called with rate 15, `market_rates.insert` not called with 15.
  - edit with `sold_today` absent → no call to `sales.delete`.
  - sale insert failure on new harvest → harvest kept, redirect with `notice` containing "sale was not saved".
  - `saveSale` DB error `'sale date cannot be before the harvest date'` → `{ ok:false, fieldErrors: { sale_date: [...] } }`.
  - `deleteSale` → deletes from `sales` and `market_rates` (`source='sale_form'`), calls `generateReportsAround`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run tests/unit` — PASS.
- [ ] **Step 5: Commit** `feat: sale server actions`

---

### Task 4: Harvest form UI

**Files:**
- Modify: `src/components/harvests/HarvestForm.tsx`, `src/components/harvests/HarvestFormLoader.tsx`, `src/lib/i18n/dict.ts`
- Create: `src/components/harvests/SaleFields.tsx` (shared by harvest form and sale form), `src/components/harvests/MarketRateFields.tsx`

**Interfaces:**
- Consumes: `billableNuts`, `previewSale`, `saveHarvest`.
- Produces: `<SaleFields method prefix defaults suggestions={{ markets: string[]; buyers: string[] }} />` (inputs named per Task 2; `prefix` `'sale_'` in harvest form, `''` in sale form) and `<MarketRateFields markets={string[]} />`.

Layout per spec "Harvest form" sketch: Large row (mudi + loose), Small row (mudi + loose), "= N billable nuts" preview;
"Sold today" checkbox reveals `SaleFields` (only on new harvests; on edit show "Sale is managed on the harvest page" link);
collapsible "Today's market rate (optional)". Loader selects grade columns and distinct past `buyer`/`market_name`
from `sales` plus market names from `market_rates` for `<datalist>` suggestions.

- [ ] **Step 1:** Implement. **Step 2:** `npm run lint && npx tsc --noEmit` clean for these files.
- [ ] **Step 3:** `npm run dev`; new harvest 80+15 / 10+0 shows 17,015; sold today rate 15 transport 500 shows ₹2,55,225 gross / ₹2,54,725 net; edit of a legacy harvest shows its values. Tamil toggle shows new labels.
- [ ] **Step 4: Commit** `feat: grade and sold-today harvest form`

---

### Task 5: Harvest detail + list

**Files:**
- Modify: `src/app/(app)/harvests/[id]/page.tsx`, `src/app/(app)/harvests/page.tsx`, `src/lib/i18n/dict.ts`
- Create: `src/components/harvests/SaleCard.tsx`, `src/components/harvests/SaleForm.tsx`, `src/components/harvests/DeleteSaleButton.tsx`

**Interfaces:**
- Consumes: `harvest_stats` sale columns (Task 1), `saveSale`/`deleteSale` (Task 3), `SaleFields`/`MarketRateFields` (Task 4).

Detail: unsold → "Not sold · expected ₹X at latest rate" (or "No market rate yet") + "Record sale" (SaleForm, date default
`todayIST()`). Sold → SaleCard: date, rate + unit, market, buyer, transport, gross, net, and
"vs market on sale day: +₹A (+B%)" from `revenue − expected_at_sale` (hide when null); Edit (SaleForm prefilled) and
DeleteSaleButton (confirm dialog). List: columns date, farm, quantity, status badge Sold/Unsold, revenue (actual net or
"~expected"); `?unsold=1` filter link "Unsold only".

- [ ] **Step 1:** Implement. **Step 2:** lint + tsc clean.
- [ ] **Step 3:** dev check: record sale on unsold harvest, edit it, delete it (returns to unsold), sale date before harvest shows field error, unsold filter works.
- [ ] **Step 4: Commit** `feat: record sales from harvest page`

---

### Task 6: Revenue consumers — dashboard, profit, reports

**Files:**
- Modify: `src/components/dashboard/panels.tsx` (revenue chart), `src/app/(app)/dashboard/page.tsx` (KPI sub-label), `src/app/(app)/expenses/page.tsx` (profit), `src/lib/reports/snapshot.ts`, `src/app/(app)/reports/[id]/page.tsx`, `src/lib/reports/prompt.ts` if it reads revenue/rate
- Test: `tests/unit/generate-reports.test.ts` / `tests/unit/prompt.test.ts`, `tests/db/reports.test.ts`

**Interfaces:**
- Consumes: `sales_monthly`, `harvest_stats` (Task 1).
- Produces: `ReportSnapshot.harvest` gains optional `grades?: Grades` and `sale?: { date: string; rate: number; market: string|null; buyer: string|null; transport: number; gross: number; net: number; expectedAtSale: number|null } | null`; for mudi, `quantity` = `large_mudi + small_mudi` and `nuts` = billable nuts. Existing `rate`/`revenue` keys kept (rate = sale rate, revenue = gross) so old and new snapshots share rendering.

- Market panel "actual" revenue series: `sales_monthly.net` by sale month; "estimated" series: `harvest_stats.estimated_revenue` by harvest month (unsold only, as before).
- Expenses profit: Σ `net` from `sales_monthly` for current year (label "Revenue (sold, after transport)").
- Dashboard KPI sub-label: "Sold this year, after transport".

- [ ] **Step 1: Failing tests:** snapshot of sold harvest includes `sale.net` 29500 and `grades`; report page renderer (or its pure formatter) handles a fixture snapshot without `grades`/`sale` (old shape) without throwing; prompt mentions buyer/sale date when sold.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `npm test` — all PASS; `npm run lint`; `npm run build`.
- [ ] **Step 5: Commit** `feat: revenue and profit from sales`

---

### Task 7: Apply to Supabase, push, smoke test

Owner pre-approved (2026-11-28) applying via Supabase MCP and pushing.

- [ ] **Step 1:** `npm test && npm run lint && npm run build` — all green.
- [ ] **Step 2:** Supabase MCP `execute_sql` read-only check: count harvests, harvests with `sale_rate`, `market_rates` with `source='harvest_form'` (record numbers).
- [ ] **Step 3:** `apply_migration` name `0012_harvest_grades_sales` with the file contents. Then verify: sales count = earlier `sale_rate` count; harvest_form rows = 0; `select * from harvest_stats limit 5` works; `get_advisors` security — no new warnings.
- [ ] **Step 4:** Merge `feat/grades-sales` into `main`, push `origin main` (Vercel auto-deploys). Smoke test on the deployed URL: harvest list, one harvest detail, dashboard, expenses.
- [ ] **Step 5:** Update `README.md` (migration list) and `docs/superpowers/2026-11-21-follow-ups.md` (partial sales, per-grade price as future items). Commit + push.
