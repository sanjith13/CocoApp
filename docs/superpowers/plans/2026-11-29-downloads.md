# Downloads: Yearly Report & Harvests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Yearly farm report as Excel (Gemini-ready, with Read me) and PDF, a copyable Gemini prompt, and harvests CSV/Excel downloads.

**Architecture:** A server-only loader fetches the year's data through the user's RLS client; pure builders turn it into sheet tables (header + typed rows); thin GET route handlers render xlsx (exceljs), pdf (@react-pdf/renderer) or csv and stream them as attachments.

**Tech Stack:** Next.js 16 route handlers (nodejs runtime), Supabase RLS client, exceljs, @react-pdf/renderer, @fontsource/noto-sans-tamil, zod v4, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-downloads-design.md`

## Global Constraints

- All queries through `createServerClient()` (RLS); no admin/service client. 401 when no session.
- Params: `year` 1990–2100; `farm` uuid or `all` ("all" = active farms); dates ISO; `format` enum; zod-validated, 400 on bad input.
- Excel numbers stored as numbers; units in headers; ISO dates; mudi and ton quantities in separate columns.
- CSV: UTF-8 BOM, RFC 4180 quoting, CRLF line endings.
- Year semantics per spec Calls: Harvests by harvest date, Sales/Profit/Summary revenue by sale date.
- Filenames: `cocoapp-<slug>-<year>.xlsx|pdf`, `cocoapp-harvests-<slug>-<from>_<to>.csv|xlsx`; slug = lowercase farm name, non-alphanumerics → `-`, or `all`.
- PDF English; Tamil-capable font (Noto Sans Tamil) for name cells; never blank glyphs.
- `runtime = 'nodejs'`, `maxDuration = 60`. Button strings via T/useT + Tamil.

## Review Focus

1. Another user's farm id in `farm=` ⇒ 404/empty, never their data (Task 2 test with mocked RLS-empty result).
2. CSV injection: cells starting with `= + - @` prefixed with `'` (Task 1 test).
3. Year with no data ⇒ valid file with headers and "No data" Summary note, not a 500 (Task 1/2 tests).
4. Mixed mudi/ton farm ⇒ nuts and tons in separate columns, never summed (Task 1 test).
5. Large export (≥ 5,000 harvest rows) paged via existing `fetchAll` helper, not truncated at 1,000 (Task 1).

---

### Task 1: Loader + pure builders + prompt

**Files:** Create `src/lib/export/load.ts` (server-only), `src/lib/export/sheets.ts`, `src/lib/export/csv.ts`, `src/lib/export/prompt.ts`, `tests/unit/export-sheets.test.ts`, `tests/unit/export-csv.test.ts`.

**Produces:**
- `type Sheet = { name: string; columns: { key: string; header: string; type: 'text'|'number'|'date' }[]; rows: Record<string, string|number|null>[] }`
- `loadYearData(supabase, { year, farm: string|'all' }) → Promise<YearData>` (farms with acreage/trees/active, harvests (harvest_stats), sales, expense shares + expenses, farm_money_monthly, weather_monthly, fertilizer_npk, npk_progress, pest_incidents, market_rate_monthly_range, mandi monthly, selling_rate_avg per farm). Uses `fetchAll` (src/lib/supabase/paged.ts) for row sets.
- `buildYearSheets(data: YearData) → Sheet[]` in the spec's sheet order with spec columns; `readMeRows(meta)`.
- `loadHarvests(supabase, { from, to, farm, unsold }) → HarvestExportRow[]`; `harvestSheet(rows) → Sheet`.
- `toCsv(sheet: Sheet) → string` (BOM, quoting, CRLF, formula-injection guard).
- `geminiPrompt({ year, farms: {name, acreage, trees}[] }) → string`.
- [ ] TDD per Review Focus 2–5 + column/sheet names; commit `feat: export loaders, sheet builders, csv, gemini prompt`.

### Task 2: Excel + CSV routes

**Files:** `npm i exceljs`; create `src/lib/export/xlsx.ts` (`sheetsToXlsx(sheets: Sheet[]) → Promise<Buffer>`: bold frozen header row, number formats ₹ `#,##0.00`, dates `yyyy-mm-dd`, column widths), `src/app/api/export/year/route.ts` (format xlsx|pdf — pdf branch added in Task 3; until then 400 for pdf), `src/app/api/export/harvests/route.ts` (csv|xlsx), `tests/unit/export-routes.test.ts`.
- [ ] Tests: 401 no session; 400 bad params; xlsx response has correct content-type + disposition filename; workbook re-read with exceljs has expected sheet names and numeric cells; csv body starts with BOM. Commit `feat: excel and csv export routes`.

### Task 3: PDF

**Files:** `npm i @react-pdf/renderer @fontsource/noto-sans-tamil`; create `src/lib/export/pdf.tsx` (`yearReportPdf(sheets, meta) → Promise<Buffer>`: title page block, Summary table, one compact table per sheet capped at 200 rows with "… see Excel" note; Noto Sans Tamil registered from the package's .woff for name columns); wire pdf branch in `/api/export/year`; `next.config.ts` `serverExternalPackages` if needed.
- [ ] Test: renders a non-empty PDF buffer starting with `%PDF` for a fixture incl. a Tamil name; `npm run build` passes. Commit `feat: year report PDF`.

### Task 4: UI

**Files:** `src/components/export/YearDownloads.tsx` (links to `/api/export/year?...` for xlsx/pdf + Copy prompt button, prompt passed from server), dashboard page (render it with current farm/year), `src/components/export/HarvestDownloads.tsx` + harvests page (Year + Farm pickers via search params, CSV/Excel links honouring `unsold`), `src/lib/i18n/dict.ts`.
- [ ] lint/tsc/test/build. Commit `feat: download buttons and Gemini prompt`.

### Task 5: Push & verify

- [ ] Full tests/lint/build; merge to main; push; Vercel success; Postgres logs; follow-ups + memory; owner to try downloads.
