# Money Dashboard & Shared Expenses Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expenses shareable across farms (acreage split, editable) and a Money dashboard tab ranking farms and showing where money goes.

**Architecture:** Migration 0013 moves expense ownership to `user_id` and farm attribution to `expense_shares`; an atomic `save_expense` RPC writes expense + shares; SQL views/functions aggregate money per farm/month/category/year. TS holds only the acreage-split preview and chart shaping helpers.

**Tech Stack:** Next.js 16 App Router (cacheComponents, Server Actions), Supabase Postgres + RLS, zod v4, Recharts, Vitest + PGlite.

**Spec:** `docs/superpowers/specs/2026-11-28-money-dashboard-design.md`

## Global Constraints

- Split default: `share_i = round(total × acreage_i / Σacreage, 2)`; remainder to largest-acreage farm (ties: first by name); Σacreage = 0 ⇒ equal split, remainder to first farm. Shares must sum exactly to total.
- Shares are stored amounts; nothing recomputes them later.
- Revenue = `sales` net of transport, dated by `sale_date`; expenses dated by expense `date`; year boundaries by stored dates; default year = current IST year (`todayIST()`).
- "All farms" = active farms only; All = Σ ranking rows.
- Per-tree uses `tree_count_on(farm, period end)` where period end = Dec 31 of year, or today for the current year; per-acre uses current `farms.acreage`. Show "—" for 0/unknown denominators.
- Nut and ton production never summed together.
- Categories are free text, stored lowercase. Pie: top 6 by amount + "Other".
- RLS on every table, `security_invoker` views, `security invoker` + `set search_path = public` functions, `(select auth.uid())`, grants as 0012.
- All new UI strings via `T`/`useT` with Tamil entries in `src/lib/i18n/dict.ts`.
- Editing an expense is out of scope (add + delete only, as today).

## Review Focus

1. A shared expense counted once in "All" totals and split correctly per farm (Task 1 DB test: ₹10,000 over 14 ac + 10 ac ⇒ 5833.33 + 4166.67, All = 10,000).
2. Shares not summing to total, duplicate farm, or another user's farm ⇒ rejected by `save_expense` with a friendly error (Task 1 + Task 3 tests).
3. A year with no money still lists every active farm with zeros (Task 1 test).
4. Rounding: ₹100 over three equal farms ⇒ 33.34 / 33.33 / 33.33 (Task 2 test).
5. Farm with 0 acreage / 0 trees ⇒ "—", not Infinity/NaN (Task 1 + Task 4 tests).

---

### Task 1: Migration 0013 — shares, RPC, money views

**Files:**
- Create: `supabase/migrations/0013_expense_shares.sql`, `tests/db/money.test.ts`
- Modify: `tests/db/expenses.test.ts` (inserts now via shares / RPC)

**Interfaces — Produces:**
- `expenses(id, user_id default auth.uid(), date, category, amount, notes, created_at)` — `farm_id` removed.
- `expense_shares(id, expense_id fk cascade, farm_id fk cascade, amount numeric(12,2) >= 0, unique(expense_id, farm_id))`.
- `save_expense(p_date date, p_category text, p_amount numeric, p_notes text, p_shares jsonb) returns uuid` — `p_shares` = `[{"farm_id": uuid, "amount": number}, ...]`. Errors (exact): `'choose at least one farm'`, `'a farm appears twice'`, `'farm not found'`, `'shares must add up to the total'`.
- View `farm_money_monthly(farm_id, month date, revenue, expenses, profit)` — full outer join of `sales_monthly` (net, summed over methods) and shares by expense month.
- View `expense_category_monthly(farm_id, month date, category, amount)`.
- Function `farm_money_year(p_year int) returns table(farm_id uuid, farm_name text, acreage numeric, trees int, revenue numeric, expenses numeric, profit numeric, nuts numeric, tons numeric)` — one row per active farm owned by caller (zeros when no data); trees at period end per Global Constraints.

- [ ] **Step 1: Failing tests in `tests/db/money.test.ts`:**
  `save_expense splits stored as given` (14/10 ac, shares 5833.33/4166.67 ⇒ two share rows); `rejects shares not summing`; `rejects duplicate farm`; `rejects other user's farm` (error 'farm not found'); `rejects empty farm list`; `delete expense cascades shares`; `RLS: other user cannot see expense or shares`; `farm_money_monthly: revenue by sale month, expenses by expense month`; `farm_money_year lists farm with no data as zeros`; `farm_money_year trees at Dec 31 for past year`; `inactive farm excluded from farm_money_year`; migration test with `createTestDb({ upTo: '0012' })`: legacy expense (farm_id F, amount 500) ⇒ one share (F, 500), `user_id` = F's owner.
- [ ] **Step 2: Run** `npx vitest run tests/db/money.test.ts` — FAIL.
- [ ] **Step 3: Write migration.** Order: add `user_id` nullable → backfill from farms → set not null + default → create `expense_shares` (+ index on farm_id, RLS: farm owned and expense owned) → insert shares from `farm_id` → drop old `expenses_owner` policy, drop `farm_id` (and `expenses_farm_date` index) → new `expenses_owner` policy on `user_id` → RPC → views/function → grants.
- [ ] **Step 4: Run** `npx vitest run tests/db` — PASS (update `tests/db/expenses.test.ts` helpers).
- [ ] **Step 5: Commit** `feat(db): expense shares and money views (0013)`

---

### Task 2: Split + chart-shaping domain helpers, expense validation

**Files:**
- Create: `src/lib/domain/money.ts`, `tests/unit/money.test.ts`
- Modify: `src/lib/validation/expense.ts`, `tests/unit/` expense validation tests (create `tests/unit/expense-validation.test.ts` if none)

**Interfaces — Produces:**
- `splitByAcreage(total: number, farms: { id: string; name: string; acreage: number }[]): { farm_id: string; amount: number }[]`
- `topCategories(rows: { category: string; amount: number }[], n = 6): { category: string; amount: number }[]` — top n by amount, rest summed as `'other'` (merged with an existing 'other').
- `toQuarterly(rows: { month: string; revenue: number; expenses: number; profit: number }[]): same shape keyed 'YYYY-Qn'`
- `perUnit(value: number, denom: number | null): number | null` — null when denom null/0.
- `rankFarms(rows: FarmYearRow[], sort: 'profit_acre' | 'profit_tree' | 'revenue_acre' | 'nuts_acre'): RankedRow[]` — nulls last. `FarmYearRow` mirrors `farm_money_year` columns (numbers).
- `expenseSchema` now: `date, category, amount, notes, shares` where `shares` is parsed from form fields `farm_id` (repeated checkbox values) and `share_<farmId>` amounts; output `{ date, category, amount, notes, shares: {farm_id, amount}[] }`. Errors: no farm ⇒ on `farm_id` "Choose at least one farm"; sum ≠ amount ⇒ on `shares` "Shares must add up to the total". One farm ticked with no share field ⇒ share = amount.

- [ ] **Step 1: Failing tests:** `splitByAcreage(10000, 14/10 ac) ⇒ [5833.33, 4166.67]`; `splitByAcreage(100, three 0-ac farms) ⇒ [33.34, 33.33, 33.33]`; sum always equals total (property over a few cases); `topCategories` with 8 categories ⇒ 7 entries incl. other; `toQuarterly` Jan–Apr ⇒ Q1, Q2; `perUnit(5,0) === null`; `rankFarms` nulls last; schema cases above.
- [ ] **Step 2: Run** `npx vitest run tests/unit/money.test.ts tests/unit/expense-validation.test.ts` — FAIL.
- [ ] **Step 3: Implement.** Schema takes `FormData` entries: action passes `{...Object.fromEntries(form), farm_id: form.getAll('farm_id')}`; document that in a comment.
- [ ] **Step 4: Run** — PASS. **Step 5: Commit** `feat: acreage split and money helpers`

---

### Task 3: Expense form, action, list

**Files:**
- Modify: `src/app/(app)/expenses/actions.ts`, `src/components/expenses/ExpenseForm.tsx`, `src/app/(app)/expenses/page.tsx`, `src/lib/i18n/dict.ts`
- Test: create `tests/unit/expense-actions.test.ts` (mock pattern of `tests/unit/harvest-actions.test.ts`)

**Interfaces:** Consumes `save_expense` RPC (Task 1), `expenseSchema`, `splitByAcreage` (Task 2). `saveExpense(prev, form)` signature unchanged; calls `supabase.rpc('save_expense', {...})`; maps the four RPC error messages to field errors (`farm_id` for first three, `shares` for the sum). Revalidate `/expenses` and `/dashboard`.

Form per spec sketch: farm checkboxes with acreage; when ≥2 ticked show editable share inputs (`share_<farmId>`) prefilled by `splitByAcreage` and recomputed when amount or ticks change (until the user edits a share; after manual edit only the "= total ✓/✗" line updates); Save disabled when shares ≠ total. FormLoader loads `farms(id, name, acreage)` active only. Summary card: expenses total from `expenses.amount` for the year (unchanged meaning); by-category unchanged. Recent list: load shares with farm names; show farm name for single share, "Shared: A, B" for multiple.

- [ ] **Step 1: Failing action tests:** rpc called with shares from form; RPC error 'shares must add up to the total' ⇒ fieldErrors.shares; 'farm not found' ⇒ fieldErrors.farm_id.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4:** `npm test`, `npm run lint`, `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** `feat: shared expenses form`

---

### Task 4: Money dashboard tab

**Files:**
- Create: `src/components/dashboard/MoneyPanel.tsx`, `src/components/charts/CategoryPie.tsx`
- Modify: `src/app/(app)/dashboard/page.tsx` (TABS + `year`, `sort`, `period` search params, href builder), `src/lib/i18n/dict.ts`
- Test: helpers already tested in Task 2; add a test for any new pure helper.

**Interfaces:** Consumes `farm_money_monthly`, `expense_category_monthly`, `farm_money_year` (Task 1), `topCategories`, `toQuarterly`, `perUnit`, `rankFarms` (Task 2); existing `BarLineCombo`, `Section` pattern in `panels.tsx`, `formatINR`.

Per spec "UI — Money tab": year picker pills (years with any sale or expense, from `farm_money_monthly`, plus current year); KPI row (revenue, expenses, profit, profit/acre, profit/tree) for selected farm or All (All = Σ `farm_money_year` rows); ranking (only when farm = All) with sort pills `profit_acre|profit_tree|revenue_acre|nuts_acre`, horizontal bar per farm; "Where money goes" pie (`CategoryPie`, Recharts PieChart, top 6 + Other) and category × farm table; trend `monthly|quarterly` toggle → `BarLineCombo` with revenue/expenses bars and profit line. Empty states with link to `/expenses`. Search params: `year`, `sort`, `period` only kept in href when tab = money.

- [ ] **Step 1:** Implement. **Step 2:** `npm test`, lint, tsc, `npm run build` clean.
- [ ] **Step 3: Commit** `feat: money dashboard tab`

---

### Task 5: Apply, push, verify

Owner pre-approved applying via Supabase MCP and pushing main (2026-11-28).

- [ ] **Step 1:** `npm test && npm run lint && npm run build` green.
- [ ] **Step 2:** Live pre-check: counts of expenses, expenses with null/missing farm; backup `_bak_0013_expenses` (RLS on, revoke anon/authenticated).
- [ ] **Step 3:** `apply_migration` `0013_expense_shares`; verify share count = expense count, Σshares = Σamount, `select * from farm_money_year(2026)` works; security advisors no new warnings.
- [ ] **Step 4:** Merge to main, push; wait for Vercel status success; check Postgres logs for errors.
- [ ] **Step 5:** Append deferred minors to `docs/superpowers/2026-11-21-follow-ups.md`; commit + push.
