# Money Dashboard & Shared Expenses — Design (Phase 2, piece 2)

Date: 2026-11-28 · Status: approved
Source: `C:\Users\Sanjith.M\Downloads\CocoAppPhase2.txt` (Revenue / Expense / Profitability dashboards, Advanced Farm Analytics).
Builds on piece 1 (`2026-11-28-harvest-grades-and-sales-design.md`): revenue = sales, net of transport, dated by sale date.

## Intent

The owner runs several farms and wants two answers from the money view: **which farm earns best for its size**, and
**where the money goes**. Some costs (one labour team, one tractor, one transport trip) serve several farms, so a fair
farm comparison needs expenses that can be shared across farms.

## Goals

- Expense entry lets the owner tick one or more farms. Multiple farms ⇒ amount split **by acreage** by default, shown
  before saving, each share editable by hand (shares must add up to the total).
- A new **Money** tab on the dashboard (sixth tab, same farm filter) with a **year picker**:
  KPIs, farm ranking, where-money-goes breakdown, revenue-vs-expense trend.

## Non-goals

- Editing an existing expense (today the app supports add + delete only; unchanged). Delete removes all its shares.
- Fertilizer application cost (piece 3). The expenses list is the only cost source for profit; piece 3's fertilizer
  cost is for nutrient analysis only and must not be added to profit (avoid double counting).
- Merging the possible duplicate farm ("kelaku thootam" 14 ac vs "Kelaku thootam" 16 ac) — data cleanup, separate.
- PDF/Excel export (piece 5).

## Anti-goals

- A shared expense must never be counted twice in "All farms" totals.
- Changing a farm's acreage later must not rewrite old splits (shares are stored amounts, not computed at view time).

## Approaches (owner handed over the how; Claude picked A)

- **A — expense + per-farm shares (chosen).** `expenses` keeps date, category, total, notes, owner; new
  `expense_shares(expense_id, farm_id, amount)`. Farm analytics read shares. Manual splits possible; delete cascades.
- B — duplicate expense row per farm with a group id. Edits must keep copies in sync; partial failure = disagreement.
- C — store farm list, split at view time by acreage. Rejected: acreage changes rewrite history; no manual split.

## Data model

### `expenses` changes
- Add `user_id uuid not null default auth.uid() references auth.users on delete cascade` (backfilled from the farm owner).
- `farm_id` removed after its data moves into shares.
- RLS: owner = `user_id = (select auth.uid())`.

### New `expense_shares`
```
id uuid pk
expense_id uuid not null references expenses on delete cascade
farm_id uuid not null references farms on delete cascade
amount numeric(12,2) not null check (amount >= 0)
unique (expense_id, farm_id)
```
- Sum of shares = `expenses.amount` (enforced by the save path writing both in one database call — an RPC function
  `save_expense(...)` that inserts expense + shares in one transaction and checks the sum; *builder's call on exact
  signature*).
- RLS: share visible/writable when its farm is owned by the caller AND its expense is owned by the caller.
- Migration: every existing expense ⇒ one share (its farm, full amount). (Live DB currently has 0 expenses.)

### Acreage split (default, shown in the form before saving)
`share_i = round(total × acreage_i / Σacreage, 2)`; rounding remainder added to the largest-acreage farm so shares sum
exactly to the total. If Σacreage = 0, split equally. Same function used in TS (form preview) — the server saves
whatever shares the form submits after checking they sum to the total.

## Analytics (database views, `security_invoker`)

- `farm_money_monthly(farm_id, month, revenue, expenses, profit)` — revenue from `sales_monthly.net`
  (all methods summed — money can be summed across methods), expenses from shares by expense month.
- `expense_category_monthly(farm_id, month, category, amount)` — from shares joined to expenses.
- Per-year farm ranking computed from those + `farms.acreage` + `tree_count_on(farm, period end)`:
  `revenue_per_acre, expense_per_acre, profit_per_acre, profit_per_tree, revenue_per_tree, expense_per_tree,
  nuts_per_acre, nuts_per_tree, tons_per_acre`. *My call:* trees = count in effect at the end of the year
  (or today for the current year); acreage = current acreage (no history exists).
- Nut and ton production are never summed together (existing rule); ranking shows nuts/acre for mudi harvests and
  tons/acre for ton harvests separately.

## UI — Money tab

```
[Production][Weather][Fertilizer][Market][Pests][Money]   Farm: All ▾  Year: 2026 ▾

Revenue ₹4,20,000   Expenses ₹1,10,000   Profit ₹3,10,000   Profit/acre ₹12,900   Profit/tree ₹…

Farm ranking  sort: profit/acre ▾ (profit/acre · profit/tree · revenue/acre · nuts/acre)
  kelaku thootam   ₹18,200/acre  ₹1,100/tree  ████████████
  merku thotam     ₹ 6,400/acre  ₹  420/tree  ████

Where money goes                Revenue vs expenses   (monthly | quarterly)
  pie by category                 bars revenue / expenses, line profit
  + table: category × farm
```
- Year picker: years that have any sale or expense, default current IST year.
- Farm filter "All" ⇒ ranking shows every active farm; a single farm ⇒ ranking hidden, KPIs/charts for that farm.
- Ranking row with no acreage (0) shows "—" for per-acre.
- Empty states: "No expenses yet — add one on the Expenses page" etc.
- Charts with Recharts like the other tabs; colours per existing dashboard conventions.
- All strings via `T`/`useT` with Tamil entries.

## UI — Expense form

```
Date [..]  Category [Labour ▾]  Amount ₹ [10000]
Farms  [x] kelaku thootam (14 ac)  [x] merku thotam (10 ac)  [ ] Kelaku thootam (16 ac)
Split (by acreage, editable):  kelaku thootam ₹ [5833.33]   merku thotam ₹ [4166.67]   = ₹10,000 ✓
Notes [..]                                                            [Save]
```
- One farm ticked ⇒ no split row (share = total).
- Editing a share recomputes nothing else; the "= total ✓/✗" line turns red when shares ≠ total and Save is blocked.
- Expense list shows farms as "Shared: A, B" for multi-farm expenses.
- "Profit this year" card on the Expenses page stays; it already uses sales net; expense total unchanged (shares sum
  to totals).

## Constraints

- Postgres-first calculations, RLS on every table, `security_invoker` views, pinned `search_path`,
  `(select auth.uid())`, grants as 0009/0012.
- Vitest + PGlite TDD; existing 183 tests stay green.
- New migration `0013_expense_shares.sql`. Owner pre-approved applying via Supabase MCP and pushing main once tests pass.

## Calls made after builder check (owner may correct)

- **Categories are free text** (migration 0011 dropped the fixed list; the form suggests defaults + past ones). The pie
  shows the top 6 categories by amount for the selected year + "Other"; colours assigned by rank from the dashboard
  palette. The category × farm table lists every category.
- **Farm filter semantics:** single farm ⇒ that farm's shares and that farm's sales. "All" ⇒ sum over **active**
  farms' shares and sales, so All always equals the sum of the ranking rows (consistent with `dashboard_kpis`, which
  already filters to active farms). A share on an inactive farm drops out of All — intended.
- **Ranking rows:** every active farm appears for the chosen year, including farms with no money (zeros). Per-acre
  shows "—" when acreage is 0; per-tree shows "—" when the tree count at period end is 0 or unknown.
- **Year boundary:** by the stored dates (`sale_date`, expense `date`, both plain dates). Default year = current IST year.
- **Migration 0013:** drops `expenses.farm_id` in the same migration after moving it to shares (live DB has 0
  expenses; covered by a partial-apply migration test like 0012). Take backup tables before applying, as with 0012.
- **`save_expense` RPC:** `security invoker` (RLS applies). It also rejects: duplicate farm ids, farms not owned by the
  caller, shares not summing exactly to the total, empty farm list. Returns the new expense id.
- **Expenses page "Profit this year" card:** unchanged meaning — all of the owner's expenses (sum of shares = sum of
  totals) and all sales net for the current year; the page has no farm filter.

## Left to the builder

- Exact RPC signature for atomic expense + shares save, view names beyond those above, chart component split.
