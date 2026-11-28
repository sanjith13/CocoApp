# Harvest Grades & Sale Entry — Design (Phase 2, piece 1)

Date: 2026-11-28 · Status: approved
Source: `C:\Users\Sanjith.M\Downloads\CocoAppPhase2.txt` (Phase 2 requirements). This doc covers only piece 1 of 6
(order agreed: 1 grades+sales, 2 money dashboards, 3 organic fertilizer, 4 market analytics, 5 downloads, 6 farm journal).

## Intent

Every harvest comes in mixed: Large and Small coconuts. Today the app hard-codes 1 mudi = 200 nuts and assumes a
harvest is sold the same day at a rate typed on the harvest. In reality the owner sometimes sells the same day and
sometimes holds the lot and sells later. The app must record grades and record the sale separately, so revenue and
profit reflect what was actually received, and the owner can see expected-vs-actual (did holding pay off?).

## Goals

- Harvest form (mudi method) captures Large and Small separately: mudi count + loose nuts for each.
- Billable nut count computed automatically.
- Separate sale record per harvest: date, rate, market, buyer, transport cost, notes.
- Sale entered with the harvest (same-day) or later from the harvest page.
- Unsold harvest shows expected revenue; sold harvest shows actual revenue and expected-vs-actual difference.

## Non-goals

- Partial sales (one harvest sold in parts). One sale per harvest, whole lot, "for now".
- Different prices per grade — owner confirmed Large and Small sell at the same price.
- Grades for the ton method (weight is weight).
- Revenue/expense/profit chart dashboards (piece 2).

## Anti-goals

- Sale rates must NOT feed market-rate averages as if they were observed market rates (reason approach C was rejected).
- No double counting of transport: it lives on the sale only, not also as an expense.

## Grade rules (confirmed by owner)

| Grade | 1 mudi = | Loose nuts |
|---|---|---|
| Large | 200 billable nuts | 1 loose = 1 billable |
| Small | 100 billable nuts (the 2-small-for-1 ratio is already built into the 100) | 2 loose = 1 billable *(proposal accepted implicitly; owner may correct)* |

`billable_nuts = round(large_mudi × 200) + large_loose + round(small_mudi × 100) + floor(small_loose / 2)`

Example: 80 mudi Large + 15 loose, 10 mudi Small ⇒ 16,015 + 1,000 = 17,015 billable nuts.
Mudi counts keep one decimal place, as today (`numeric(8,1)`).

## Approaches

- **A — separate `sales` table, unique per harvest (chosen).** Unsold = no sale row. Partial sales later = drop the
  unique constraint. Cost: one join in revenue queries.
- B — nullable sale columns on `harvests`. Simplest now, but partial sales later means moving them out again.
- C — record sale as a linked `market_rates` row. Rejected: mixes observed market rates with achieved prices.

Owner picked A.

## Data model

### `harvests` changes
- Replace `mudi_count`, `extra_nuts` with `large_mudi numeric(8,1)`, `large_loose int`, `small_mudi numeric(8,1)`,
  `small_loose int` (all ≥ 0, default 0, mudi method only; ton method requires all zero/null).
- Mudi method requires billable_nuts > 0.
- `coconut_count` (generated) redefined as billable_nuts. Keep the column name so existing views/code keep meaning
  "nut quantity" — *builder's call whether to rename to `billable_nuts`; if renamed, update all readers.*
- Drop `sale_rate` and generated `revenue` from `harvests` (moved to `sales`).
- `weight_ton`, `method`, unique `(farm_id, harvest_date)` unchanged.

### New `sales` table
```
id uuid pk
harvest_id uuid not null unique references harvests on delete cascade
sale_date date not null           -- check: sale_date >= harvest date (enforced in trigger or action)
rate numeric(12,2) not null > 0   -- per nut (mudi harvests) or per ton (ton harvests); unit follows harvest.method
market_name text null             -- free text, suggestions from past sales + market list
buyer text null                   -- free text, suggestions from past buyers
transport_cost numeric(12,2) not null default 0 >= 0
notes text null
created_at, updated_at
```
Revenue (gross) = quantity × rate, where quantity = billable_nuts (mudi) or weight_ton (ton).
Net sale revenue = gross − transport_cost.
RLS: owner via harvest → farm → user, same pattern as `harvests` policy (`(select auth.uid())`). Grants as 0009.

### Migration of existing data (`0012_...`)
- `large_mudi = mudi_count`, `large_loose = extra_nuts`, small = 0.
- Each harvest with `sale_rate not null` ⇒ sales row with `sale_date = harvest_date`, `rate = sale_rate`,
  transport 0, market_name from the linked `harvest_form` row. Then all `harvest_form` rows are relabelled
  `source='manual'`, `harvest_id = null` (kept as market history; see "Sale rate vs market rate").
- Must run cleanly on the live DB (few rows) and in PGlite tests.

## Revenue & profit semantics

- **Expected revenue** (unsold): billable_nuts × latest `whole_nut_per_nut` rate, or weight × latest
  `dehusked_per_ton` rate — existing `estimated_revenue()` logic, now gated on "no sale row" instead of
  `sale_rate is null`.
- **Actual revenue**: from `sales`. **Dated by `sale_date`** for revenue/profit-per-period (cash basis) —
  *my call: money arrives on sale day; production charts stay dated by harvest date.*
- Expected-vs-actual on a sold harvest: expected = quantity × latest market rate **as of the sale date**
  (*my call*: compares holding outcome against market at sale time) — shown as ₹ and %.
- Profit = Σ net sale revenue (gross − transport) − Σ expenses, per period.
- Dashboard "revenue YTD" and `0010` profit logic switch from `harvests.revenue` to `sales`.

## UI

### Harvest form (new / edit)
```
Method       (•) Mudi  ( ) Ton
Large        [ 80 ] mudi  + [ 15 ] loose
Small        [ 10 ] mudi  + [  0 ] loose
             = 17,015 billable nuts
[x] Sold today
    Rate ₹ [ 15 ] /nut   Market [Kangayam ▾]  Buyer [Murugan ▾]  Transport ₹ [ 500 ]
             = ₹2,55,225 gross · ₹2,54,725 net
```
- "Sold today" unchecked ⇒ harvest saved unsold.
- Live preview uses one shared TS function mirroring the SQL formula (as `src/lib/domain/harvest.ts` does today).

### Harvest detail page
- Unsold: "Not sold · expected ₹X at latest rate" + **Record sale** button opening the sale form (date defaults today).
- Sold: sale card (date, rate, market, buyer, transport, gross/net) + expected-vs-actual line; edit / delete sale.

### Harvest list
- Columns: date, farm, billable nuts or tons, status (Sold / Unsold), revenue (actual or "~expected").
- Filter: unsold only (to find held lots).

### Tamil
- New labels added to the i18n dictionary (Large/Small, loose, billable, sold, buyer, transport, record sale).

## Touch list (found in recon)

SQL: `0002` (harvests, `estimated_revenue`, `harvest_stats`), `0006_dashboard` (quantity/revenue sums, revenue_ytd),
`0010_expenses` (profit), `0008_reports` if it reads revenue. Code: `HarvestForm.tsx`, `HarvestFormLoader.tsx`,
`harvests/page.tsx`, `harvests/[id]/page.tsx`, `dashboard/page.tsx`, `components/dashboard/panels.tsx`,
`expenses/page.tsx`, `lib/domain/harvest.ts`, `lib/validation/harvest.ts`, `lib/reports/snapshot.ts`.
Views must be dropped/recreated in dependency order in the new migration.

## Constraints

- Postgres-first calculations (approach A of the MVP spec): billable count generated column, revenue via views.
- RLS on every table; security_invoker views; pinned search_path; `(select auth.uid())`.
- Tests: Vitest + PGlite, TDD. Existing 132+ tests must stay green.
- New migration file `0012_harvest_grades_sales.sql`; applied to remote after local tests pass;
  owner pre-approved (2026-11-28) Claude applying it via Supabase MCP and pushing once tests pass.
- Report snapshots already stored keep their old shape; new snapshots include grade breakdown + sale. Report page must
  render both shapes.

## Sale rate vs market rate (owner decision: option a)

The sale rate is the price fixed with the trader, not a market observation. The sale form writes **only** to `sales`.
Harvest and sale forms get an optional separate field "Today's market rate" (market picker + rate) that writes a
`market_rates` row (`source='harvest_form'` or new `'sale_form'`). Leaving it blank writes nothing.
Migration: existing `market_rates` rows with `source='harvest_form'` are the only market history the app has
(13 Kangayam rates, 2024-09 to 2026-11). **Owner decision 2026-11-28 (after live check): keep them as market history**,
relabelled `source='manual'` with `harvest_id = null`. Their sale rates are also copied into `sales` (via `sale_rate`).
Only new sale prices stay out of market history.

## Calls made after builder check (owner may correct)

- **Expected rate:** both grades use `whole_nut_per_nut` (same price confirmed). Ton harvests use `dehusked_per_ton`.
  Latest rate from any market, as today. Sold harvest with no market rate on/before sale date ⇒ expected-vs-actual
  shown as "no market rate" (null), no fallback to later rates.
- **Date bases:** production by harvest date; revenue, `revenue_ytd`, profit by sale date; expenses by expense date.
  A month can show production with no revenue (held lot) — intended, that is the point of the sale split.
- **Editing a sold harvest:** quantity/grade edits allowed (sale revenue recomputes, it is derived). Method change
  blocked while a sale exists (delete sale first). DB trigger blocks harvest_date > sale_date from either side.
- **Deletes:** hard delete, confirm dialog; deleting a sale returns harvest to unsold. No audit trail.
- **Report snapshots:** old snapshots render from stored JSON only, never recomputed.
- **Ton sales form:** same form, unit "/ton", transport allowed.
- **Legacy `sale_rate`:** copied as-is; MVP rule was per-nut for mudi, per-ton for ton, so units already match.

## Left to the builder

- Exact view restructuring, naming of new views/functions, form component split.
- Whether sale date ≥ harvest date is a DB trigger or validation only (prefer DB).
- Suggestion list source for buyer/market (distinct past values is fine).
