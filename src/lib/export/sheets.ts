/** Pure builders: raw loader rows (PostgREST strings) in, typed sheets out. No I/O here. */

export type Cell = string | number | null
export type Column = { key: string; header: string; type: 'text' | 'number' | 'date' }
export type Sheet = { name: string; columns: Column[]; rows: Record<string, Cell>[] }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>

export type FarmInfo = { id: string; name: string; acreage: string | number; trees: number | null; active: boolean }
export type HarvestExportRow = Raw & { farm: string }

export type YearData = {
  year: number
  meta: { farmLabel: string; generatedAt: string }
  farms: FarmInfo[]
  harvests: Raw[] // harvest_stats, harvest date in the year
  sales: Raw[] // harvest_stats, sale date in the year
  expenses: Raw[] // {id,date,category,amount,notes,source}
  shares: Raw[] // {expense_id,farm_id,amount}
  money: Raw[] // farm_money_monthly
  weather: Raw[] // weather_monthly
  fertilizer: Raw[] // fertilizer_npk
  npk: Raw[] // npk_progress
  pests: Raw[]
  rates: Raw[] // market_rate_monthly_range
  mandi: Raw[] // mandi_prices rows
  rateAvg: Record<string, { avg_per_nut: unknown; avg_per_ton: unknown } | undefined> // by farm id, plus 'all'
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const txt = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v))
const r2 = (n: number | null): number | null => (n === null ? null : Math.round(n * 100) / 100)
const sum = (xs: (number | null)[]): number => xs.reduce<number>((a, b) => a + (b ?? 0), 0)
const month = (v: unknown): string | null => (v ? String(v).slice(0, 7) : null)
const col = (key: string, header: string, type: Column['type'] = 'text'): Column => ({ key, header, type })

// ---------------------------------------------------------------- harvests

const HARVEST_COLUMNS: Column[] = [
  col('farm', 'Farm'),
  col('harvest_date', 'Harvest date', 'date'),
  col('method', 'Method'),
  col('large_mudi', 'Large mudi', 'number'),
  col('large_loose', 'Large loose nuts', 'number'),
  col('small_mudi', 'Small mudi', 'number'),
  col('small_loose', 'Small loose nuts', 'number'),
  col('billable_nuts', 'Billable nuts', 'number'),
  col('weight_t', 'Weight (t)', 'number'),
  col('sold', 'Sold (Y/N)'),
  col('sale_date', 'Sale date', 'date'),
  col('rate', 'Rate', 'number'),
  col('rate_unit', 'Rate unit'),
  col('gross', 'Gross (₹)', 'number'),
  col('transport', 'Transport (₹)', 'number'),
  col('net', 'Net (₹)', 'number'),
  col('market', 'Market'),
  col('buyer', 'Buyer'),
  col('expected_now', 'Expected now (₹, unsold only)', 'number'),
  col('notes', 'Notes'),
]

export function harvestSheet(rows: HarvestExportRow[]): Sheet {
  return {
    name: 'Harvests',
    columns: HARVEST_COLUMNS,
    rows: rows.map((r) => {
      const sold = !!r.sale_id
      const mudi = r.method === 'mudi'
      return {
        farm: txt(r.farm),
        harvest_date: txt(r.harvest_date),
        method: txt(r.method),
        large_mudi: num(r.large_mudi),
        large_loose: num(r.large_loose),
        small_mudi: num(r.small_mudi),
        small_loose: num(r.small_loose),
        billable_nuts: mudi ? num(r.coconut_count) : null,
        weight_t: mudi ? null : num(r.weight_ton),
        sold: sold ? 'Y' : 'N',
        sale_date: sold ? txt(r.sale_date) : null,
        rate: sold ? num(r.sale_rate) : null,
        rate_unit: sold ? (mudi ? '₹/nut' : '₹/ton') : null,
        gross: sold ? num(r.revenue) : null,
        transport: sold ? num(r.transport_cost) : null,
        net: sold ? num(r.net_revenue) : null,
        market: sold ? txt(r.market_name_sold) : null,
        buyer: sold ? txt(r.buyer) : null,
        expected_now: sold ? null : num(r.estimated_revenue),
        notes: txt(r.notes),
      }
    }),
  }
}

// ---------------------------------------------------------------- read me

export function readMeRows(meta: { farmLabel: string; year: number; generatedAt: string }): { item: string; detail: string }[] {
  return [
    { item: 'Farm', detail: meta.farmLabel },
    { item: 'Year', detail: String(meta.year) },
    { item: 'Generated at', detail: `${meta.generatedAt} (IST)` },
    { item: 'Currency', detail: '₹ (Indian rupee). Units are in the column headers.' },
    { item: 'Mudi', detail: 'Counting unit for harvested nuts. Large mudi = 200 billable nuts, Small mudi = 100 billable nuts.' },
    { item: 'Billable nuts', detail: 'Nuts counted for sale. Large: mudi x 200 + loose nuts. Small: mudi x 100 + half the loose small nuts (rounded down). Mudi-method harvests only; ton-method harvests use weight (t). The two are never summed.' },
    { item: 'Loose nuts', detail: 'Single nuts counted outside whole mudi, per grade (Large / Small).' },
    { item: 'Harvest date vs sale date', detail: 'Harvests are listed by harvest date. Revenue is counted on the sale date, net of transport cost, so a harvest sold next year counts as next year revenue.' },
    { item: 'Expected vs actual revenue', detail: 'Actual = quantity x sale rate (gross) less transport (net). Expected = quantity x the owner market rate on the sale date (or today, for unsold harvests).' },
    { item: 'Shared expenses', detail: 'A bill shared by several farms is split by acreage; each farm share is one row in Expenses.' },
    { item: 'Fertilizer', detail: 'Organic fertilizer is bought by the load; kg per load is stored on the fertilizer. Rows give loads, total kg, nutrient kg and cost.' },
    { item: 'NPK basis', detail: 'N, P₂O₅ and K₂O: nutrient kg = quantity (kg) x nutrient % / 100.' },
    { item: 'NPK target per tree', detail: 'Default TNAU recommendation 560/320/1200 g N/P/K per tree per year unless the farm sets its own; target = grams x trees.' },
    { item: 'Tree count', detail: 'Trees on the last day of the period (year end, or today for the current year).' },
    { item: 'Mandi prices', detail: 'Government Agmarknet reference prices in ₹/quintal (100 kg). Not the owner sale price.' },
    { item: 'Weather', detail: 'Daily data from Open-Meteo, aggregated monthly. Climate class compares monthly rainfall with the long-run normal (dry / normal / wet).' },
  ]
}

// ---------------------------------------------------------------- year sheets

const ym = (d: unknown) => String(d ?? '').slice(0, 7)

function summarySheet(data: YearData): Sheet {
  const columns = [
    col('farm', 'Farm'),
    col('acreage', 'Acreage (acres)', 'number'),
    col('trees', 'Trees (year end)', 'number'),
    col('harvests', 'Harvests', 'number'),
    col('billable_nuts', 'Billable nuts', 'number'),
    col('tons', 'Harvested (t)', 'number'),
    col('revenue', 'Revenue (₹)', 'number'),
    col('expenses', 'Expenses (₹)', 'number'),
    col('profit', 'Profit (₹)', 'number'),
    col('profit_per_acre', 'Profit per acre (₹)', 'number'),
    col('profit_per_tree', 'Profit per tree (₹)', 'number'),
    col('avg_rate_per_nut', 'Avg selling rate (₹/nut)', 'number'),
    col('avg_rate_per_ton', 'Avg selling rate (₹/ton)', 'number'),
    col('rainfall_mm', 'Rainfall (mm)', 'number'),
    col('n_pct', 'N applied vs target (%)', 'number'),
    col('p_pct', 'P applied vs target (%)', 'number'),
    col('k_pct', 'K applied vs target (%)', 'number'),
    col('note', 'Note'),
  ]
  const npkBy = new Map(data.npk.map((n) => [n.farm_id, n]))
  const pct = (applied: unknown, target: unknown): number | null => {
    const t = num(target)
    const a = num(applied)
    return t && a !== null ? r2((a / t) * 100) : null
  }

  const line = (name: string, f: FarmInfo[], rateKey: string): Record<string, Cell> => {
    const ids = new Set(f.map((x) => x.id))
    const hv = data.harvests.filter((x) => ids.has(x.farm_id))
    const money = data.money.filter((x) => ids.has(x.farm_id))
    const revenue = sum(money.map((m) => num(m.revenue)))
    const expenses = sum(money.map((m) => num(m.expenses)))
    const profit = revenue - expenses
    const acreage = sum(f.map((x) => num(x.acreage)))
    const trees = sum(f.map((x) => x.trees))
    const rate = data.rateAvg[rateKey]
    const npks = f.map((x) => npkBy.get(x.id)).filter(Boolean) as Raw[]
    const notes: string[] = []
    const inactive = f.filter((x) => !x.active)
    if (inactive.length) notes.push('farm inactive')
    const empty = hv.length === 0 && money.length === 0 && !data.sales.some((s) => ids.has(s.farm_id))
    if (empty) notes.push('No data for this year')
    const npkSum = (k: string) => (npks.length ? sum(npks.map((n) => num(n[k]))) : null)
    return {
      farm: name,
      acreage: r2(acreage),
      trees,
      harvests: hv.length,
      billable_nuts: sum(hv.filter((x) => x.method === 'mudi').map((x) => num(x.coconut_count))),
      tons: r2(sum(hv.filter((x) => x.method === 'ton').map((x) => num(x.weight_ton)))),
      revenue: r2(revenue),
      expenses: r2(expenses),
      profit: r2(profit),
      profit_per_acre: acreage ? r2(profit / acreage) : null,
      profit_per_tree: trees ? r2(profit / trees) : null,
      avg_rate_per_nut: r2(num(rate?.avg_per_nut)),
      avg_rate_per_ton: r2(num(rate?.avg_per_ton)),
      rainfall_mm: data.weather.some((w) => ids.has(w.farm_id) && num(w.total_rain) !== null)
        ? r2(sum(data.weather.filter((w) => ids.has(w.farm_id)).map((w) => num(w.total_rain))))
        : null,
      n_pct: npks.length ? pct(npkSum('applied_n_kg'), npkSum('target_n_kg')) : null,
      p_pct: npks.length ? pct(npkSum('applied_p_kg'), npkSum('target_p_kg')) : null,
      k_pct: npks.length ? pct(npkSum('applied_k_kg'), npkSum('target_k_kg')) : null,
      note: notes.length ? notes.join('; ') : null,
    }
  }

  const rows = data.farms.map((f) => line(f.name, [f], f.id))
  const allRow = line('All farms', data.farms, data.farms.length === 1 ? data.farms[0].id : 'all')
  if (data.farms.length === 0) allRow.note = 'No data for this year'
  if (data.farms.length !== 1) rows.push(allRow)
  return { name: 'Summary', columns, rows }
}

function productionSheet(data: YearData, farmName: (id: string) => string): Sheet {
  const groups = new Map<string, { farm: string; month: string; method: string; nuts: number; tons: number; n: number }>()
  for (const h of data.harvests) {
    const key = `${h.farm_id}|${ym(h.harvest_date)}|${h.method}`
    const g = groups.get(key) ?? { farm: farmName(h.farm_id), month: ym(h.harvest_date), method: String(h.method), nuts: 0, tons: 0, n: 0 }
    g.nuts += num(h.coconut_count) ?? 0
    g.tons += num(h.weight_ton) ?? 0
    g.n += 1
    groups.set(key, g)
  }
  const rows = [...groups.values()]
    .sort((a, b) => a.farm.localeCompare(b.farm) || a.month.localeCompare(b.month) || a.method.localeCompare(b.method))
    .map((g) => ({
      farm: g.farm,
      month: g.month,
      method: g.method,
      nuts: g.method === 'mudi' ? g.nuts : null,
      tons: g.method === 'ton' ? r2(g.tons) : null,
      harvests: g.n,
    }))
  return {
    name: 'Production (monthly)',
    columns: [
      col('farm', 'Farm'),
      col('month', 'Month'),
      col('method', 'Method'),
      col('nuts', 'Billable nuts (mudi method)', 'number'),
      col('tons', 'Weight (t, ton method)', 'number'),
      col('harvests', 'Harvests', 'number'),
    ],
    rows,
  }
}

function salesSheet(data: YearData, farmName: (id: string) => string): Sheet {
  return {
    name: 'Sales',
    columns: [
      col('farm', 'Farm'),
      col('harvest_date', 'Harvest date', 'date'),
      col('sale_date', 'Sale date', 'date'),
      col('method', 'Method'),
      col('nuts', 'Billable nuts', 'number'),
      col('tons', 'Weight (t)', 'number'),
      col('rate', 'Rate (₹/nut or ₹/ton)', 'number'),
      col('rate_unit', 'Rate unit'),
      col('gross', 'Gross (₹)', 'number'),
      col('transport', 'Transport (₹)', 'number'),
      col('net', 'Net (₹)', 'number'),
      col('market', 'Market'),
      col('buyer', 'Buyer'),
      col('expected_at_sale', 'Expected at sale (₹)', 'number'),
      col('vs_market_pct', 'vs market (%)', 'number'),
    ],
    rows: data.sales.map((s) => {
      const mudi = s.method === 'mudi'
      const gross = num(s.revenue)
      const exp = num(s.expected_at_sale)
      return {
        farm: farmName(s.farm_id),
        harvest_date: txt(s.harvest_date),
        sale_date: txt(s.sale_date),
        method: txt(s.method),
        nuts: mudi ? num(s.coconut_count) : null,
        tons: mudi ? null : num(s.weight_ton),
        rate: num(s.sale_rate),
        rate_unit: mudi ? '₹/nut' : '₹/ton',
        gross,
        transport: num(s.transport_cost),
        net: num(s.net_revenue),
        market: txt(s.market_name_sold),
        buyer: txt(s.buyer),
        expected_at_sale: exp,
        vs_market_pct: gross !== null && exp ? r2(((gross - exp) / exp) * 100) : null,
      }
    }),
  }
}

function expensesSheet(data: YearData, farmName: (id: string) => string): Sheet {
  const byId = new Map(data.expenses.map((e) => [e.id, e]))
  const rows: Record<string, Cell>[] = []
  for (const s of data.shares) {
    const e = byId.get(s.expense_id)
    if (!e) continue
    rows.push({
      date: txt(e.date),
      category: txt(e.category),
      total: num(e.amount),
      farm: farmName(s.farm_id),
      farm_share: num(s.amount),
      notes: txt(e.notes),
      source: txt(e.source) ?? 'manual',
    })
  }
  rows.sort((a, b) => String(a.date).localeCompare(String(b.date)))
  return {
    name: 'Expenses',
    columns: [
      col('date', 'Date', 'date'),
      col('category', 'Category'),
      col('total', 'Total (₹)', 'number'),
      col('farm', 'Farm'),
      col('farm_share', 'Farm share (₹)', 'number'),
      col('notes', 'Notes'),
      col('source', 'Source'),
    ],
    rows,
  }
}

function npkSheet(data: YearData): Sheet {
  const by = new Map(data.npk.map((n) => [n.farm_id, n]))
  const rows = data.farms.map((f): Record<string, Cell> => {
    const n = by.get(f.id)
    if (!n) {
      return {
        farm: f.name, trees: f.trees, target_n_kg: null, target_p_kg: null, target_k_kg: null,
        applied_n_kg: null, applied_p_kg: null, applied_k_kg: null, n_pct: null, p_pct: null, k_pct: null,
        note: f.active ? null : 'farm inactive',
      }
    }
    const pct = (a: unknown, t: unknown) => {
      const tv = num(t)
      const av = num(a)
      return tv && av !== null ? r2((av / tv) * 100) : null
    }
    return {
      farm: f.name,
      trees: num(n.trees),
      target_n_kg: r2(num(n.target_n_kg)),
      target_p_kg: r2(num(n.target_p_kg)),
      target_k_kg: r2(num(n.target_k_kg)),
      applied_n_kg: r2(num(n.applied_n_kg)),
      applied_p_kg: r2(num(n.applied_p_kg)),
      applied_k_kg: r2(num(n.applied_k_kg)),
      n_pct: pct(n.applied_n_kg, n.target_n_kg),
      p_pct: pct(n.applied_p_kg, n.target_p_kg),
      k_pct: pct(n.applied_k_kg, n.target_k_kg),
      note: null,
    }
  })
  return {
    name: 'NPK vs target',
    columns: [
      col('farm', 'Farm'),
      col('trees', 'Trees (year end)', 'number'),
      col('target_n_kg', 'Target N (kg)', 'number'),
      col('target_p_kg', 'Target P (kg)', 'number'),
      col('target_k_kg', 'Target K (kg)', 'number'),
      col('applied_n_kg', 'Applied N (kg)', 'number'),
      col('applied_p_kg', 'Applied P (kg)', 'number'),
      col('applied_k_kg', 'Applied K (kg)', 'number'),
      col('n_pct', 'N (%)', 'number'),
      col('p_pct', 'P (%)', 'number'),
      col('k_pct', 'K (%)', 'number'),
      col('note', 'Note'),
    ],
    rows,
  }
}

function mandiSheet(data: YearData): Sheet {
  const g = new Map<string, { market: string; commodity: string; variety: string | null; month: string; total: number; n: number }>()
  for (const m of data.mandi) {
    const p = num(m.modal_price)
    if (p === null) continue
    const key = `${m.market}|${m.commodity}|${m.variety ?? ''}|${ym(m.arrival_date)}`
    const x = g.get(key) ?? { market: String(m.market), commodity: String(m.commodity), variety: txt(m.variety), month: ym(m.arrival_date), total: 0, n: 0 }
    x.total += p
    x.n += 1
    g.set(key, x)
  }
  const rows = [...g.values()]
    .sort((a, b) => a.market.localeCompare(b.market) || a.commodity.localeCompare(b.commodity) || (a.variety ?? '').localeCompare(b.variety ?? '') || a.month.localeCompare(b.month))
    .map((x) => ({ market: x.market, commodity: x.commodity, variety: x.variety, month: x.month, avg_modal: r2(x.total / x.n) }))
  return {
    name: 'Mandi prices (monthly)',
    columns: [
      col('market', 'Market'),
      col('commodity', 'Commodity'),
      col('variety', 'Variety'),
      col('month', 'Month'),
      col('avg_modal', 'Avg modal price (₹/quintal)', 'number'),
    ],
    rows,
  }
}

export function buildYearSheets(data: YearData): Sheet[] {
  const names = new Map(data.farms.map((f) => [f.id, f.name]))
  const farmName = (id: string) => names.get(id) ?? '(unknown farm)'
  const byFarmDate = <T extends Raw>(xs: T[], dateKey: string) =>
    [...xs].sort((a, b) => farmName(a.farm_id).localeCompare(farmName(b.farm_id)) || String(a[dateKey]).localeCompare(String(b[dateKey])))

  const readMe: Sheet = {
    name: 'Read me',
    columns: [col('item', 'Item'), col('detail', 'Detail')],
    rows: readMeRows({ ...data.meta, year: data.year }),
  }

  const harvests = harvestSheet(data.harvests.map((h) => ({ ...h, farm: farmName(h.farm_id) })))

  const profit: Sheet = {
    name: 'Profit (monthly)',
    columns: [
      col('farm', 'Farm'),
      col('month', 'Month'),
      col('revenue', 'Revenue (₹)', 'number'),
      col('expenses', 'Expenses (₹)', 'number'),
      col('profit', 'Profit (₹)', 'number'),
    ],
    rows: byFarmDate(data.money, 'month').map((m) => ({
      farm: farmName(m.farm_id),
      month: month(m.month),
      revenue: num(m.revenue),
      expenses: num(m.expenses),
      profit: num(m.profit),
    })),
  }

  const weather: Sheet = {
    name: 'Weather (monthly)',
    columns: [
      col('farm', 'Farm'),
      col('month', 'Month'),
      col('avg_temp', 'Avg temp (°C)', 'number'),
      col('rainfall_mm', 'Rainfall (mm)', 'number'),
      col('avg_humidity', 'Avg humidity (%)', 'number'),
      col('climate_class', 'Climate class'),
    ],
    rows: byFarmDate(data.weather, 'month').map((w) => ({
      farm: farmName(w.farm_id),
      month: month(w.month),
      avg_temp: r2(num(w.avg_temp)),
      rainfall_mm: r2(num(w.total_rain)),
      avg_humidity: r2(num(w.avg_humidity)),
      climate_class: txt(w.climate_class),
    })),
  }

  const fertilizer: Sheet = {
    name: 'Fertilizer',
    columns: [
      col('date', 'Date', 'date'),
      col('farm', 'Farm'),
      col('fertilizer', 'Fertilizer'),
      col('unit', 'Unit'),
      col('loads', 'Loads', 'number'),
      col('kg', 'Quantity (kg)', 'number'),
      col('n_kg', 'N (kg)', 'number'),
      col('p_kg', 'P (kg)', 'number'),
      col('k_kg', 'K (kg)', 'number'),
      col('cost', 'Cost (₹)', 'number'),
      col('cost_per_nutrient_kg', 'Cost (₹ per kg nutrient)', 'number'),
    ],
    rows: [...data.fertilizer]
      .sort((a, b) => String(a.date).localeCompare(String(b.date)))
      .map((f) => ({
        date: txt(f.date),
        farm: farmName(f.farm_id),
        fertilizer: txt(f.fertilizer_name),
        unit: txt(f.unit),
        loads: num(f.loads),
        kg: num(f.quantity_kg),
        n_kg: r2(num(f.n_kg)),
        p_kg: r2(num(f.p_kg)),
        k_kg: r2(num(f.k_kg)),
        cost: num(f.cost),
        cost_per_nutrient_kg: r2(num(f.cost_per_nutrient_kg)),
      })),
  }

  const pests: Sheet = {
    name: 'Pests',
    columns: [
      col('date', 'Date', 'date'),
      col('farm', 'Farm'),
      col('pest', 'Pest'),
      col('severity', 'Severity'),
      col('notes', 'Notes'),
    ],
    rows: [...data.pests]
      .sort((a, b) => String(a.date).localeCompare(String(b.date)))
      .map((p) => ({
        date: txt(p.date),
        farm: farmName(p.farm_id),
        pest: txt(p.pest_name),
        severity: txt(p.severity),
        notes: txt(p.remarks),
      })),
  }

  const rates: Sheet = {
    name: 'Market rates (monthly)',
    columns: [
      col('rate_type', 'Rate type'),
      col('month', 'Month'),
      col('low', 'Low (₹)', 'number'),
      col('avg', 'Average (₹)', 'number'),
      col('high', 'High (₹)', 'number'),
    ],
    rows: [...data.rates]
      .sort((a, b) => String(a.rate_type).localeCompare(String(b.rate_type)) || String(a.month).localeCompare(String(b.month)))
      .map((r) => ({
        rate_type: txt(r.rate_type),
        month: month(r.month),
        low: r2(num(r.min_rate)),
        avg: r2(num(r.avg_rate)),
        high: r2(num(r.max_rate)),
      })),
  }

  const sheets = [
    readMe,
    summarySheet(data),
    productionSheet(data, farmName),
    harvests,
    salesSheet(data, farmName),
    expensesSheet(data, farmName),
    profit,
    weather,
    fertilizer,
    npkSheet(data),
    pests,
    rates,
  ]
  if (data.mandi.length) sheets.push(mandiSheet(data))
  return sheets
}
