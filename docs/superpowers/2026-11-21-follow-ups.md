# MVP follow-ups (deferred review findings)

Collected from task and final reviews on 2026-11-21. None block the MVP.

- Task 3: minor (deferred): extra_nuts no >=0 check, allowed nonzero on ton harvests.
- Task 3: minor (deferred): no test for change_pct when prev qty = 0 (unreachable via constraint).
- Task 3: minor (deferred): report evidence summary-only; report "Implemented" section stale re CHECK.
- Task 4: minor (deferred): 6 no-explicit-any lint errors in tests/db/harvest.test.ts (from Task 3).
- Task 4: minor (deferred): no getUser() defence-in-depth in (app) layout; formatPct(-0.04) shows ▼ 0.0%.
- Task 5: minor (deferred): createFarm cleanup-delete error ignored; foreign/nonexistent farmId returns ok:true for 0-row update; effective_date regex accepts 2026-13-45; duplicate variety names show generic error; variety replace non-atomic.
- Task 6: minor (deferred): edit with non-matching id no error; lastMethod from latest 200 harvests only; stored-farm default flashes; future-date block client-only.
- Task 6: minor (deferred): HarvestActionResult.warning now dead on saveHarvest; estimated_revenue evaluated per view row (perf at scale); unguarded numeric read in list.
- Task 7: minor (deferred): cron bearer compare not constant-time; sequential ingest no maxDuration; current partial month classified vs full normal (Task 9 KPI should use completed months or label partial); old-location rows remain after lat/long move; no test heatwave across month boundary; climate_class null when normal=0; updateFarm moved-check race.
- Task 7: minor (deferred): zero-history location re-fetches archive daily; 29 Feb path only tested via helper.
- Task 7: minor (deferred): empty .in() list no short-circuit; URL length limit ~200 active farms; test fake ignores filter args; normals-fetch failure still counts recent rows.
- Task 8: minor (deferred): quantity_kg display unformatted; per-acre NPK not shown in UI (view has it); seeds re-insert on migration re-run.
- Task 8: minor (deferred): RLS db test asserts only toThrow; getFertilizerEffect returns raw DB error.message (consistent with other actions).
- Task 9: minor (deferred): fetchAll silent stop at 20k rows; seasonal note wording loose; All-farms seasonal shown if any farm qualifies.
- Task 10: minor (deferred): up to 3 sequential snapshots (~27 queries) before redirect; "View harvest report" link 404s for old harvests; reports not regenerated on fertilizer/pest/weather changes (point-in-time by design); db test reimplements upsert inline.
- Task 11: minor (deferred): Supabase/Vercel UI labels unverified against live dashboards.
- Final fix re-review: backfill-retry oldRows query truncates above ~125 active farms; delete actions return ok for RLS-blocked 0-row deletes.
- Final review Important #6 follow-up done (delete buttons); still no edit for rates/applications/pests.

## Phase 2 piece 1 — harvest grades & sales (2026-11-28)

Future items (spec non-goals): partial sales (drop `sales.harvest_id` unique), per-grade pricing.
Live: migration 0012 applied 2026-11-28; backup tables `_bak_0012_harvests`, `_bak_0012_market_rates` (RLS-locked) — drop after ~1 week once data is confirmed.
Deferred minors from SDD reviews:
- 0012 backfill bumped every `harvests.updated_at`; `sales`/`sales_monthly` no anon grant; ton revenue unrounded in views.
- No upper bounds on mudi/sale_rate/transport (oversize → raw numeric overflow error).
- deleteSale market-rate delete failure only logged; sale actions show no notice on report-regeneration failure; thin sale-action tests.
- FieldError duplicated in 3 components; sale inputs lost when toggling "Sold today"; SaleForm Cancel ineffective after a validation error.
- Untranslated: "Harvest not found.", "No harvests yet…", nut/ton unit labels, report row labels (Grades / Sold on / Buyer).
- Report: mudi quantity shown as mudi while change % uses billable nuts; no tests for sold-ton / null expectedAtSale report rows.
- Sale notes not in report snapshot; extra `sales` query for notes on harvest page.

## Phase 2 piece 2 — shared expenses & money dashboard (2026-11-28)

Live: migration 0013 applied 2026-11-28; backup `_bak_0013_expenses` (was empty) — drop with the 0012 backups.
Deferred minors from SDD reviews:
- Farm delete leaves an expense whose shares are gone but whose amount still counts in expenses-page totals (no farm-delete UI today).
- Non-numeric share amount string to save_expense gives a raw cast error (app form can't send one).
- /expenses "Profit this year" counts all farms; Money tab "All" counts active farms only (by design) — totals differ once a farm with expenses is deactivated.
- Save enabled with 0 farms ticked (server rejects cleanly); no tests for inactive-farm save / nonexistent farm uuid / p_notes passthrough.
- Money tab: years with only inactive-farm data show as pills; pie colours repeat after 5 slices; chart legend labels English-only; parseYear boundary tests.

## Phase 2 piece 3 — organic fertilizer, costing, NPK targets (2026-11-29)

Live: migration 0014 applied 2026-11-29; backups `_bak_0014_fertilizer_applications` (empty), `_bak_0014_fertilizer_master` — drop with the others.
Deferred minors from SDD reviews:
- Seed Tamil names kept as written in the Phase 2 doc (குப்பை மண், புளுக்கை, எரவு); admin can edit name_ta — native-speaker check pending.
- loads × price can exceed cost numeric(12,2) → raw error (needs a product cap).
- Service-role farm delete leaves a fertilizer expense (auth.uid() fallback null).
- npk_progress has no pct columns (UI computes); extract(year) filters not indexable.
- 99.6% shows "100%" with amber bar; cost summary "kg N+P+K" includes uncosted rows; duplicated year/pill logic; no empty state with no farms.
- ids not uuid-validated; untranslated validation messages, "Manage fertilizers", FarmForm "Saved."/"Soil type".

## Phase 2 piece 4 — market analytics & Agmarknet (2026-11-29)

Live: migration 0015 applied 2026-11-29 (additive). Cron `/api/cron/agmarknet` daily ~18:00 IST; needs `AGMARKNET_API_KEY` in Vercel. After the first run, confirm stored rows are Tamil Nadu only and note which markets appear.
Deferred minors from SDD reviews:
- A failed page drops that commodity's rows for the day; no truncation flag at the 2,000-row cap; worst-case runtime can exceed 300 s if the API hangs.
- A row with one bad price is dropped entirely (other prices lost).
- Partial `valueAtYearAvg` when only some lots have a year average; "No market rates yet" shown when unsold lots' rate type has no data even if others exist.
- Chart series labels (High/Average/Low/Modal) and "N sales in YEAR" not translated; label high/low as "year high/low".
- Missing-month seasonal test weak; past-year sell data union typing; unused i18n key "latest rate vs year average".
- Test harness blanket grants mask table-grant behaviour (verified live: authenticated cannot insert mandi_prices; anon cannot execute market_kpis).

## Phase 2 piece 5 — downloads (2026-11-29)

Live: no migration. New deps exceljs, @react-pdf/renderer, @fontsource/noto-sans-tamil. After deploy, download one PDF with a Tamil name to confirm the font ships and ₹ renders.
Deferred minors from SDD reviews:
- Tamil shaping (vowel-sign reordering/conjuncts) in react-pdf not visually verified; no test for combining marks / ZWJ.
- selling_rate_avg "All farms" includes inactive farms (same as dashboard); harvests export "all" includes inactive farms (matches the harvests page).
- Harvests list unfiltered by default while downloads default to the current year (links are labelled with the year).
- Dashboard year picker appears in both the Year report card and the Money/Market/Fertilizer tabs.
- N+1 tree_count_on per farm for the prompt; CopyPrompt and xlsx numFmt untested; lenient `unsold` parsing; istStamp hourCycle.
