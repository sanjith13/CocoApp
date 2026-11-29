# Organic Fertilizer, Costing & NPK Targets — Design (Phase 2, piece 3)

Date: 2026-11-28 · Status: approved in conversation (owner: "looks fine, go ahead", target default approved)
Source: `C:\Users\Sanjith.M\Downloads\CocoAppPhase2.txt` — "Natural Fertilizer Intelligence", "Organic NPK Database",
"Organic Nutrient Analytics"; plus owner request: dashboard status bar showing whether the year's NPK need is reached.

## Intent

Coconut farms here feed palms mostly with local manures bought by the **tractor load at a price per load**. The owner
wants these manures in the existing fertilizer log with cost, the nutrients they add, which manure gives the cheapest
nutrients, and a yearly view of whether each farm got the N, P, K its palms need.

## Goals

- Built-in organic fertilizers (English + Tamil names) with editable NPK % and kg per load (default 2,000 kg).
- Fertilizers measured by `kg` (chemicals, as today) or `load` (manures).
- Application form: loads + price per load (load types) or kg + optional total cost (kg types). Live preview of kg,
  cost and N/P/K kg.
- A cost on an application **creates a "fertilizer" expense** for that farm/date (single share, piece 2's model);
  deleting the application deletes that expense. Profit and "Where money goes" include it automatically.
- Cost per kg of nutrient = cost ÷ (N+P+K kg) per application and per fertilizer per period.
- Admin (ADMIN_EMAILS) can edit built-in fertilizers' NPK % and kg per load. Users can still add their own.
- Dashboard Fertilizer tab: per-farm yearly NPK progress bars against a target.

## Non-goals

- Splitting one manure load across farms (log one application per farm).
- Soil-test-based recommendations; young-palm age curves (owner overrides per farm instead).
- Editing an application (add/delete only, as today).

## Anti-goals

- Fertilizer cost counted twice in profit: the auto-created expense is the only money record; the application's cost
  is a copy used for nutrient-cost analysis and must always equal the linked expense amount.
- An expense left behind when its application is deleted, or an application whose expense failed to save.

## Approaches

One sensible way (owner approved): extend the existing fertilizer master/applications rather than a separate organic
table (would duplicate the NPK view and analytics). Expense link via `fertilizer_applications.expense_id`, written in
one RPC so application + expense + share succeed or fail together.

## Data model (migration `0014_organic_fertilizer.sql`)

### `fertilizer_master`
- Add `unit text not null default 'kg' check (unit in ('kg','load'))`, `kg_per_load numeric(10,2)` (required > 0 when
  unit = 'load', null when 'kg'), `name_ta text` (Tamil name, nullable).
- Seed built-ins (user_id null), unit `load`, kg_per_load 2000:

| name | name_ta | N | P | K |
|---|---|---|---|---|
| Aatan Pulukkai (Goat manure) | ஆட்டான் புளுக்கை | 3 | 1 | 2 |
| Kozhi Eravu (Chicken manure) | கோழி எரவு | 4 | 3 | 2 |
| Panni Eravu (Pig manure) | பன்றி எரவு | 2.5 | 2 | 1.5 |
| Cow dung | மாட்டு சாணம் | 1 | 0.5 | 1 |
| Kuppa Manure | குப்பை மண் | 0.5 | 0.2 | 0.5 |
| Vermicompost | மண்புழு உரம் | 1.5 | 1 | 1 |
| Farm Yard Manure (FYM) | தொழு உரம் | 0.5 | 0.2 | 0.5 |
| Green Manure | பசுந்தாள் உரம் | 0.5 | 0.1 | 0.5 |

(*Claude's starting values beyond the Phase 2 doc's four examples; owner/admin adjusts.*)
NPK % is on the same basis as fertilizer labels (N, P₂O₅, K₂O).

### `fertilizer_applications`
- Add `loads numeric(8,2)` (load types; > 0), `price_per_load numeric(12,2)` (≥ 0, load types), `cost numeric(12,2)`
  (≥ 0, nullable; load types: loads × price_per_load rounded to 2 dp; kg types: optional entered total),
  `expense_id uuid references expenses on delete set null`.
- `quantity_kg` stays the single source for NPK math: load types store `loads × kg_per_load` at save time (so later
  kg_per_load edits don't rewrite history).

### RPC `save_fertilizer_application(...)` (security invoker)
Validates (farm owned, fertilizer visible, unit-appropriate fields), computes kg and cost, inserts the application;
if cost > 0 inserts an expense (category `fertilizer`, notes "<fertilizer name> × <loads> loads" / "<kg> kg") with one
share (that farm, full cost) and links it. Deleting an application: RPC or trigger deletes the linked expense
(cascading its shares). *Builder's call* on exact signature.

### Farm NPK targets
- `farms` add `npk_target_n_g`, `npk_target_p_g`, `npk_target_k_g` (numeric, nullable = use default).
- Defaults (TNAU, adult palm per year): **N 560 g, P 320 g, K 1,200 g per tree**.
- Editable on the farm edit page ("NPK target per tree per year (g)", blank = default).

### Views / functions
- `fertilizer_npk` gains `cost`, `unit`, `loads`, `cost_per_nutrient_kg` (null when cost null or N+P+K = 0).
- `npk_progress(p_year int)` → per active owned farm: trees (at period end, as piece 2), target_n/p/k_kg
  (= per-tree g × trees / 1000), applied_n/p/k_kg (Σ fertilizer_npk in year), pct_n/p/k.
- Admin edits of built-in rows go through the server-side admin client after `getAdminUser()` (as the admin Users
  page does); RLS for normal users unchanged (built-ins read-only).

## UI

### Fertilizer page
- Application form per the sketch: fertilizer dropdown shows Tamil name when Tamil is on; load types show Loads + Price
  per load; kg types show Kg + optional Total cost. Preview: kg · ₹cost · N/P/K kg.
- Application list shows cost and ₹ per kg nutrient.
- New "Cost per nutrient" summary for the selected period: per fertilizer — kg N+P+K, total cost, ₹/kg nutrient,
  sorted cheapest first.

### Fertilizer master page
- Columns: name (+Tamil), unit, kg/load, N/P/K. Built-ins: edit buttons only for admin. User's own: editable as today
  (+ unit and kg/load fields).

### Dashboard → Fertilizer tab
```
NPK this year — kelaku thootam (1,200 trees)        Year: 2026 ▾
N  ████████░░░░  412 / 672 kg   61%
P  ███░░░░░░░░░  101 / 384 kg   26%
K  ██████████░░ 1,210 / 1,440 kg 84%
```
- All farms ⇒ one block per active farm; single farm ⇒ its block. Green at ≥ 100%; "over target" note above 150%.
- Year picker like the Money tab (default current IST year). Farms with 0 trees: "Add tree count to see targets".

### Expenses
- Auto-created fertilizer expenses appear in the expense list with a "from fertilizer log" note; deleting them from
  the Expenses page is blocked with a message to delete the application instead (keeps cost and expense in sync).

## Constraints

- RLS everywhere, security_invoker views, invoker functions with pinned search_path, `(select auth.uid())`.
- Vitest + PGlite TDD; existing 227 tests stay green. All strings via T/useT with Tamil.
- Owner pre-approved applying via Supabase MCP and pushing main once tests pass. Backup tables before applying.

## Calls made after builder check (Claude's; owner may correct)

- **History is snapshotted:** applications store `n_pct, p_pct, k_pct` copied from the master at save time (like
  `quantity_kg`). Existing rows are backfilled from their master row. `fertilizer_npk` uses the snapshot, so an admin
  edit of a built-in only affects new applications.
- **Sync enforced in the database:** a trigger blocks update/delete of an expense linked from an application
  (message: 'this expense comes from the fertilizer log — delete the application instead'); an after-delete trigger
  on applications deletes the linked expense (also covers farm-delete cascades). The Expenses page hides the delete
  button for linked expenses.
- **Auto expense is always one share** on the application's farm (no expense edit exists).
- **Existing applications:** `unit='kg'`, cost null, no expense created or linked.
- **Past-year targets:** today's per-tree target × tree count at that year's end (same rule as piece 2).

## Left to the builder

RPC signatures, view column order, component split, exact progress-bar styling.
