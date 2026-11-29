# Downloads: Yearly Farm Report & Harvests — Design (Phase 2, piece 5)

Date: 2026-11-29 · Status: approved in conversation ("looks fine, go ahead and push")
Source: `C:\Users\Sanjith.M\Downloads\CocoAppPhase2.txt` — "Report Center", "Export Options", "Yearly Farm Report".
Owner scope: **yearly farm report** and **harvests** only.

## Intent

The owner keeps the yearly report for their own records and **uploads it to Gemini for analysis**. So the primary
output is clean, labelled, machine-readable data (Excel) with definitions of farm-specific terms, plus a readable PDF
and a copyable analysis prompt. Harvests are also downloadable as CSV/Excel.

## Goals

1. **Yearly report** for a chosen year and farm (or all active farms):
   - **Excel (.xlsx)** — sheets: `Read me`, `Summary`, `Production (monthly)`, `Harvests`, `Sales`, `Expenses`,
     `Profit (monthly)`, `Weather (monthly)`, `Fertilizer`, `NPK vs target`, `Pests`, `Market rates (monthly)`,
     `Mandi prices (monthly)` (only if any).
   - **PDF** — English summary of the same: Summary KPIs, then a compact table per section (monthly rows), no charts.
   - **Analysis prompt** — copyable text on the download panel (EN), referencing the workbook's sheet names.
2. **Harvests** for a date range (default current year) and farm filter: **CSV** and **Excel** (one sheet).
3. Download buttons: Dashboard ("Year report: Excel · PDF" + "Copy Gemini prompt") honouring the dashboard's farm and
   year; Harvests page ("Download: CSV · Excel") honouring its filters.

## Non-goals

- Downloads for other modules (expenses, fertilizer, market as separate files) — they're sheets in the yearly report.
- Charts inside PDF/Excel; Tamil text in the PDF (needs embedded Tamil font); calling Gemini from the app.
- Scheduled/emailed reports.

## Anti-goals

- No cross-user data in any file (all queries via the user's RLS client).
- Numbers in Excel stored as numbers (not formatted strings) so Gemini/Excel can compute; units live in headers.
- Mudi and ton quantities never summed in one column.

## Approaches (Claude's call, stated to owner)

Server-side generation in Next route handlers (`GET`), using the user's session (RLS): `exceljs` for xlsx,
`@react-pdf/renderer` for PDF (pure JS, works in Node serverless; may need `serverExternalPackages`), plain string for
CSV. Client-side generation was dropped (duplicates server queries, heavier bundle).

## Content definitions

### Read me sheet (static text + generated header)
Farm, year, generated-at (IST), currency ₹, and definitions: mudi (Large = 200 billable nuts, Small = 100 billable
nuts), billable nuts, loose nuts, harvest vs sale date (revenue counted on sale date, net of transport), expected vs
actual revenue, shared expenses split by acreage, fertilizer loads/kg-per-load, NPK % basis (N, P₂O₅, K₂O), NPK target
per tree (TNAU default 560/320/1200 g), tree count at period end, mandi prices ₹/quintal (government reference, not the
owner's sale price), weather source Open-Meteo.

### Sheets (columns; units in headers)
- **Summary**: one row per farm + an "All farms" row: acreage, trees, harvests, billable nuts, tons, revenue (₹),
  expenses (₹), profit (₹), profit/acre, profit/tree, avg selling rate ₹/nut and ₹/ton, rainfall total (mm),
  N/P/K applied vs target (%).
- **Production (monthly)**: farm, month, method, quantity (nuts or t), harvests.
- **Harvests**: same columns as the harvests export (below) for the year.
- **Sales**: farm, harvest date, sale date, method, quantity, rate, gross (₹), transport (₹), net (₹), market, buyer,
  expected at sale (₹), vs market (%).
- **Expenses**: date, category, total (₹), farm share (₹) per farm (one row per share), notes, source (manual /
  fertilizer log).
- **Profit (monthly)**: farm, month, revenue, expenses, profit (from `farm_money_monthly`).
- **Weather (monthly)**: farm, month, avg temp (°C), rainfall (mm), avg humidity (%), climate class.
- **Fertilizer**: date, farm, fertilizer, unit, loads, kg, N/P/K kg, cost (₹), ₹/kg nutrient.
- **NPK vs target**: farm, trees, target/applied N/P/K kg, % (from `npk_progress`).
- **Pests**: date, farm, pest, severity, notes.
- **Market rates (monthly)**: rate type, month, low, avg, high (from `market_rate_monthly_range`).
- **Mandi prices (monthly)**: market, commodity, month, avg modal (₹/quintal) — only if rows exist.

### Harvests export columns
farm, harvest date, method, large mudi, large loose, small mudi, small loose, billable nuts, weight (t), sold (Y/N),
sale date, rate, rate unit, gross (₹), transport (₹), net (₹), market, buyer, expected now (₹, unsold only), notes.
CSV: UTF-8 with BOM (so Excel shows ₹ and Tamil names correctly), RFC 4180 quoting, ISO dates.

### Gemini prompt (template, EN)
States role (agronomy + farm-finance analyst for a Tamil Nadu coconut farm), points at the sheet names, asks for:
yield trends and per-tree productivity, revenue/expense/profit drivers, best/worst months to sell vs market, weather
and fertilizer effects on yield, NPK gaps, and 5 concrete actions for next year; asks to state assumptions and data
gaps. Includes farm(s), year, acreage, trees.

## Routes

- `GET /api/export/year?year=2026&farm=<uuid|all>&format=xlsx|pdf` → file download
  (`Content-Disposition: attachment; filename="cocoapp-<farm-slug|all>-<year>.xlsx"`).
- `GET /api/export/harvests?from=YYYY-MM-DD&to=YYYY-MM-DD&farm=<uuid|all>&format=csv|xlsx`.
- Auth: user session required (401 otherwise); params validated with zod (year 1990–2100, dates ISO, farm uuid|'all');
  `runtime = 'nodejs'`, `maxDuration` 60.

## Constraints

- Builder pure functions for sheet rows (`buildYearReport(data) → sheets`) are unit-tested; route handlers thin.
- Dependencies: `exceljs`, `@react-pdf/renderer` (owner approved the design; installation is part of the build).
- No migration needed (reads existing views/functions). Strings on buttons via T/useT + Tamil.
- Owner pre-approved pushing main.

## Calls made after builder check (Claude's; owner may correct)

- **Harvests page filters:** add a compact Year and Farm picker beside the download buttons (no other page change);
  the export also honours the existing `?unsold=1`. Route params: `from`, `to`, `farm`, `unsold`.
- **Year semantics:** `Harvests` sheet = harvests with harvest date in the year (sale columns show the sale even if it
  happened the next year). `Sales` sheet = sales with sale date in the year (may include prior-year harvests).
  Summary revenue and `Profit (monthly)` both use sale date, so they reconcile.
- **Farm scope:** "All" = active farms. A single farm may be inactive (dashboard allows only active, but the route
  accepts any owned farm); NPK cells then show blank with the note "farm inactive". For a single farm, `Expenses` lists
  that farm's shares with the expense total alongside.
- **Tamil names in PDF:** never render blanks. Embed Noto Sans Tamil (OFL, from the `@fontsource/noto-sans-tamil`
  package's .woff files) and use it for name cells (farm, buyer, market, fertilizer, pest, notes); other text stays in
  the default font. If react-pdf can't load it, fall back to the Latin name where available, else "(see Excel)".
- **Summary rates/trees:** avg selling rate per farm from `selling_rate_avg(year, farm)` (₹/nut and ₹/ton separately);
  trees = year-end count (same rule as Money/NPK); All-farms trees = sum.
- **Gemini prompt** is built in the dashboard server component and passed to a small client "Copy" button.
- `maxDuration = 60` is within Vercel Hobby limits.

## Left to the builder

PDF layout details, sheet column widths/freeze panes, slug format, exact query batching.
