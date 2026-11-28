# Organic Fertilizer, Costing & NPK Targets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Load-based organic manures with cost (auto-creating expenses), cost per kg nutrient, admin-editable built-ins, and yearly NPK progress bars per farm.

**Architecture:** Migration 0014 extends `fertilizer_master`/`fertilizer_applications`/`farms`, snapshots NPK % and kg on each application, saves application + expense + share atomically in an RPC, guards the expense link with triggers, and exposes `fertilizer_npk` (extended) and `npk_progress(p_year)`. TS mirrors only the live preview math.

**Tech Stack:** Next.js 16 App Router, Supabase Postgres + RLS, zod v4, Recharts/Tailwind, Vitest + PGlite.

**Spec:** `docs/superpowers/specs/2026-11-28-organic-fertilizer-design.md`

## Global Constraints

- Units: `'kg' | 'load'`. Load types: `kg_per_load > 0` (seed 2000); kg types: `kg_per_load` null.
- Load application: `quantity_kg = loads × kg_per_load`, `cost = round(loads × price_per_load, 2)`. Kg application: `quantity_kg` entered, `cost` optional.
- Applications snapshot `n_pct, p_pct, k_pct` and `quantity_kg` at save; NPK math uses the snapshot.
- Cost > 0 ⇒ one expense (category `fertilizer`, date = application date, amount = cost) with one share (application farm, full cost), linked via `expense_id`.
- Linked expense cannot be updated/deleted directly: error `'this expense comes from the fertilizer log — delete the application instead'`. Deleting an application deletes its linked expense.
- Cost per kg nutrient = cost ÷ (N+P+K kg); null when cost null or nutrients 0.
- NPK target defaults per tree per year: N 560 g, P 320 g, K 1200 g; farm override columns nullable. Target kg = g × trees ÷ 1000; trees = `tree_count_on(farm, least(Dec 31, today IST))`.
- Progress: green at ≥ 100 %; "over target" note > 150 %.
- Admin = `getAdminUser()` (ADMIN_EMAILS); admin edits of built-ins (user_id null) use the server admin client after that check.
- RLS, security_invoker views, invoker functions with `set search_path = public`, `(select auth.uid())`. All strings T/useT + Tamil.

## Review Focus

1. Deleting a farm leaves no orphan fertilizer expense (Task 1 DB test).
2. Admin NPK edit doesn't change past applications' nutrients (Task 1 test).
3. Non-admin cannot edit built-ins via the action (Task 3 test).
4. Load fertilizer submitted without loads/price, or kg fertilizer with loads ⇒ friendly field errors (Task 2 test).
5. Farm with 0 trees ⇒ progress shows "Add tree count" not NaN (Task 1/4).

---

### Task 1: Migration 0014

**Files:** Create `supabase/migrations/0014_organic_fertilizer.sql`, `tests/db/organic.test.ts`; modify `tests/db/fertilizer.test.ts` if its inserts break.

**Produces:**
- `fertilizer_master` + `unit`, `kg_per_load`, `name_ta`; 8 seeded load rows (names, Tamil, NPK exactly as spec table).
- `fertilizer_applications` + `loads`, `price_per_load`, `cost`, `n_pct`, `p_pct`, `k_pct` (backfilled from master, then not null), `expense_id`.
- `farms` + `npk_target_n_g`, `npk_target_p_g`, `npk_target_k_g` (nullable numeric, ≥ 0).
- `save_fertilizer_application(p_farm uuid, p_date date, p_fertilizer uuid, p_quantity_kg numeric, p_loads numeric, p_price_per_load numeric, p_cost numeric, p_notes text) returns uuid` — errors: `'farm not found'`, `'fertilizer not found'`, `'enter loads and price per load'` (load type missing/≤0 loads or null price), `'enter quantity in kg'` (kg type missing/≤0 kg).
- Triggers: expense guard (update/delete), application after-delete removes linked expense.
- `fertilizer_npk` recreated with snapshot % + `unit, loads, cost, cost_per_nutrient_kg` (keep existing columns).
- `npk_progress(p_year int) returns table(farm_id, farm_name, trees int, target_n_kg, target_p_kg, target_k_kg, applied_n_kg, applied_p_kg, applied_k_kg numeric)` — active owned farms.
- `fertilizer_effect` and other dependents of `fertilizer_npk` keep working (check 0004/0006 `npk_monthly`).

- [ ] **Step 1: Failing tests** — load app 3 loads × ₹4000 goat ⇒ quantity 6000, cost 12000, N 180/P 60/K 120 kg, one expense 12000 + one share; kg app without cost ⇒ no expense; RPC error messages (4); expense update/delete blocked; app delete removes expense; farm delete leaves no expense; admin-style master update (as service) doesn't change old app's n_kg; npk_progress targets with default and override, 0 trees; `cost_per_nutrient_kg` = 12000/360; migration test (upTo 0013): legacy app gets unit kg-era snapshot % from master, cost null.
- [ ] **Step 2:** `npx vitest run tests/db/organic.test.ts` — FAIL.
- [ ] **Step 3:** Write migration (drop/recreate dependents of `fertilizer_npk` in order; grants as 0013).
- [ ] **Step 4:** `npx vitest run tests/db` — PASS; `npm test`.
- [ ] **Step 5: Commit** `feat(db): organic fertilizer, costing, NPK targets (0014)`

---

### Task 2: Validation + preview helpers

**Files:** Modify `src/lib/validation/fertilizer.ts`, `src/lib/validation/farm.ts`; create `src/lib/domain/fertilizer.ts`; tests `tests/unit/fertilizer-validation.test.ts`, `tests/unit/fertilizer-domain.test.ts`, `tests/unit/farm-validation.test.ts`.

**Produces:**
- `applicationSchema` (fields `farm_id, date, fertilizer_id, unit ('kg'|'load', hidden input), quantity_kg, loads, price_per_load, cost, notes`) — unit-specific required fields with errors on `loads`/`price_per_load` ("Enter loads"/"Enter price per load") or `quantity_kg`; fields of the other unit must be blank.
- `fertilizerSchema` + `unit`, `kg_per_load` (required > 0 when load), `name_ta` optional.
- Farm schema + `npk_target_n_g/p_g/k_g` optional ≥ 0 (blank = null).
- `previewApplication(f: {unit, kg_per_load, n_pct, p_pct, k_pct}, input: {quantity_kg?, loads?, price_per_load?, cost?}) → { kg, cost: number|null, n, p, k, costPerNutrient: number|null } | null`
- `NPK_DEFAULT_G = { n: 560, p: 320, k: 1200 }`; `progressPct(applied, target) → number|null`; `progressState(pct) → 'low'|'met'|'over'` (met ≥ 100, over > 150).
- [ ] TDD steps (RED, GREEN), commit `feat: fertilizer unit validation and preview`.

---

### Task 3: Actions & forms

**Files:** `src/app/(app)/fertilizer/actions.ts`, `src/components/fertilizer/ApplicationForm.tsx`, `src/components/fertilizer/FertilizerForm.tsx`, `src/app/(app)/fertilizer/master/page.tsx`, farm edit form/actions (`src/app/(app)/farms/...`, `src/components/farms/...` — find them), `src/app/(app)/expenses/page.tsx` (hide delete for linked), `src/lib/i18n/dict.ts`; tests `tests/unit/fertilizer-actions.test.ts`.

- `saveApplication` → `rpc('save_fertilizer_application')`, maps the 4 errors to fields (`farm_id`, `fertilizer_id`, `loads`, `quantity_kg`); revalidate `/fertilizer`, `/expenses`, `/dashboard`.
- `deleteApplication(id)` (if missing) deletes the application; DB trigger removes the expense.
- `saveFertilizer` supports unit/kg_per_load/name_ta for own rows; `updateBuiltinFertilizer(prev, form)` requires `getAdminUser()`, then admin client update of user_id-null row (NPK %, kg_per_load only). Non-admin ⇒ `{ok:false, error:'Not allowed'}`.
- ApplicationForm: dropdown shows `name_ta` when Tamil active (via i18n hook) else name; unit-specific fields; preview via `previewApplication`.
- Master page: unit, kg/load, Tamil name columns; admin edit buttons for built-ins.
- Farm edit: three optional NPK target inputs ("blank = TNAU default 560/320/1200 g").
- Expenses list: linked expenses (`expense_id` referenced by an application) show "From fertilizer log" and no delete button.
- [ ] TDD for actions (RPC args, error mapping, admin guard). lint/tsc/test/build. Commit `feat: organic fertilizer forms and admin edits`.

---

### Task 4: Analysis UI

**Files:** `src/app/(app)/fertilizer/page.tsx` (list cost + ₹/kg nutrient; "Cost per nutrient" summary per fertilizer for selected period), `src/components/dashboard/panels.tsx` FertilizerPanel (NPK progress block per farm + year picker reusing Money tab's `moneyYears`/`parseYear` pattern), `src/app/(app)/dashboard/page.tsx` (year param for fertilizer tab), `src/lib/i18n/dict.ts`.

- Progress bars per spec sketch using `progressPct`/`progressState`; 0 trees ⇒ "Add tree count to see targets" linking to the farm page.
- Summary groups `fertilizer_npk` rows by fertilizer: N+P+K kg, cost, ₹/kg nutrient, cheapest first; rows without cost excluded from ₹/kg.
- [ ] lint/tsc/test/build. Commit `feat: NPK progress and nutrient cost analysis`.

---

### Task 5: Apply, push, verify

- [ ] Full `npm test`, lint, build.
- [ ] Live pre-check + backup `_bak_0014_fertilizer_applications`, `_bak_0014_fertilizer_master`.
- [ ] `apply_migration 0014_organic_fertilizer`; verify seeds (8 load rows), snapshot backfill, `npk_progress(2026)`, advisors.
- [ ] Merge, push, wait for Vercel success, check Postgres logs.
- [ ] Follow-ups doc + memory; commit, push.
