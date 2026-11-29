import { vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { buildYearSheets, harvestSheet, readMeRows, type YearData, type HarvestExportRow } from '@/lib/export/sheets'
import { loadHarvests } from '@/lib/export/load'
import { geminiPrompt } from '@/lib/export/prompt'

const F1 = 'f1'
const F2 = 'f2'

function base(over: Partial<YearData> = {}): YearData {
  return {
    year: 2026,
    meta: { farmLabel: 'All farms', generatedAt: '2026-11-29 10:00 IST' },
    farms: [
      { id: F1, name: 'North', acreage: '5', trees: 100, active: true },
      { id: F2, name: 'South', acreage: '3', trees: 50, active: true },
    ],
    harvests: [],
    sales: [],
    expenses: [],
    shares: [],
    money: [],
    weather: [],
    fertilizer: [],
    npk: [],
    pests: [],
    rates: [],
    mandi: [],
    rateAvg: {},
    ...over,
  }
}

const h = (o: Record<string, unknown>) => ({
  id: 'h',
  farm_id: F1,
  harvest_date: '2026-03-10',
  method: 'mudi',
  coconut_count: '1000',
  weight_ton: null,
  large_mudi: '3',
  large_loose: 10,
  small_mudi: '2',
  small_loose: 5,
  sale_id: null,
  notes: null,
  ...o,
})

describe('buildYearSheets', () => {
  it('returns sheets in spec order, mandi only when rows exist', () => {
    const names = buildYearSheets(base()).map((s) => s.name)
    expect(names).toEqual([
      'Read me',
      'Summary',
      'Production (monthly)',
      'Harvests',
      'Sales',
      'Expenses',
      'Profit (monthly)',
      'Weather (monthly)',
      'Fertilizer',
      'NPK vs target',
      'Pests',
      'Market rates (monthly)',
    ])
    const withMandi = buildYearSheets(
      base({ mandi: [{ arrival_date: '2026-02-03', market: 'Pollachi', commodity: 'Coconut', variety: 'Other', modal_price: '3000' }, { arrival_date: '2026-02-04', market: 'Pollachi', commodity: 'Coconut', variety: 'Tender', modal_price: '5000' }] }),
    )
    expect(withMandi.at(-1)!.name).toBe('Mandi prices (monthly)')
    expect(withMandi.at(-1)!.rows).toEqual([
      { market: 'Pollachi', commodity: 'Coconut', variety: 'Other', month: '2026-02', avg_modal: 3000 },
      { market: 'Pollachi', commodity: 'Coconut', variety: 'Tender', month: '2026-02', avg_modal: 5000 },
    ])
  })

  it('empty year gives valid sheets with headers and a No data summary note', () => {
    const sheets = buildYearSheets(base())
    for (const s of sheets) expect(s.columns.length).toBeGreaterThan(0)
    const summary = sheets.find((s) => s.name === 'Summary')!
    const all = summary.rows.find((r) => r.farm === 'All farms')!
    expect(String(all.note)).toContain('No data')
    expect(sheets.find((s) => s.name === 'Harvests')!.rows).toEqual([])
  })

  it('keeps nuts and tons in separate columns, never summed', () => {
    const data = base({
      harvests: [
        h({ id: 'a' }),
        h({ id: 'b', method: 'ton', coconut_count: null, weight_ton: '2.5', harvest_date: '2026-03-20' }),
      ],
    })
    const sheets = buildYearSheets(data)
    const prod = sheets.find((s) => s.name === 'Production (monthly)')!
    expect(prod.rows).toHaveLength(2)
    expect(prod.rows.find((r) => r.method === 'mudi')).toMatchObject({ nuts: 1000, tons: null, harvests: 1 })
    expect(prod.rows.find((r) => r.method === 'ton')).toMatchObject({ nuts: null, tons: 2.5 })
    const north = sheets.find((s) => s.name === 'Summary')!.rows.find((r) => r.farm === 'North')!
    expect(north).toMatchObject({ harvests: 2, billable_nuts: 1000, tons: 2.5 })
  })

  it('summary reconciles money, converts numeric strings and computes profit and NPK %', () => {
    const data = base({
      harvests: [h({ id: 'a' })],
      money: [
        { farm_id: F1, month: '2026-03-01', revenue: '1000', expenses: '300', profit: '700' },
        { farm_id: F1, month: '2026-04-01', revenue: '500', expenses: '0', profit: '500' },
        { farm_id: F2, month: '2026-03-01', revenue: '0', expenses: '100', profit: '-100' },
      ],
      weather: [
        { farm_id: F1, month: '2026-03-01', avg_temp: '30.5', total_rain: '40', avg_humidity: '70', climate_class: 'normal' },
        { farm_id: F1, month: '2026-04-01', avg_temp: '31', total_rain: '10', avg_humidity: '60', climate_class: 'dry' },
      ],
      npk: [
        {
          farm_id: F1,
          farm_name: 'North',
          trees: 100,
          target_n_kg: '56',
          target_p_kg: '32',
          target_k_kg: '120',
          applied_n_kg: '28',
          applied_p_kg: '32',
          applied_k_kg: '60',
        },
      ],
      rateAvg: { [F1]: { avg_per_nut: '12.5', avg_per_ton: null }, all: { avg_per_nut: '11', avg_per_ton: null } },
    })
    const rows = buildYearSheets(data).find((s) => s.name === 'Summary')!.rows
    const north = rows.find((r) => r.farm === 'North')!
    expect(north).toMatchObject({
      acreage: 5,
      trees: 100,
      revenue: 1500,
      expenses: 300,
      profit: 1200,
      profit_per_acre: 240,
      profit_per_tree: 12,
      avg_rate_per_nut: 12.5,
      avg_rate_per_ton: null,
      rainfall_mm: 50,
      n_pct: 50,
      p_pct: 100,
      k_pct: 50,
    })
    const all = rows.find((r) => r.farm === 'All farms')!
    expect(all).toMatchObject({ acreage: 8, trees: 150, revenue: 1500, expenses: 400, profit: 1100, avg_rate_per_nut: 11 })
    expect(rows.find((r) => r.farm === 'South')!.n_pct).toBeNull()
  })

  it('NPK cells blank with "farm inactive" note for an inactive farm', () => {
    const data = base({ farms: [{ id: F1, name: 'Old', acreage: '2', trees: 10, active: false }] })
    const sheets = buildYearSheets(data)
    const npk = sheets.find((s) => s.name === 'NPK vs target')!.rows[0]
    expect(npk).toMatchObject({ farm: 'Old', applied_n_kg: null, note: 'farm inactive' })
    const s = sheets.find((s) => s.name === 'Summary')!.rows.find((r) => r.farm === 'Old')!
    expect(s.n_pct).toBeNull()
    expect(String(s.note)).toContain('farm inactive')
  })

  it('sales sheet: gross, net, vs market %', () => {
    const data = base({
      sales: [
        h({
          id: 's',
          sale_id: 'x',
          sale_date: '2026-03-15',
          sale_rate: '12',
          revenue: '12000',
          net_revenue: '11800',
          transport_cost: '200',
          market_name_sold: 'Local',
          buyer: 'Ravi',
          expected_at_sale: '10000',
        }),
      ],
    })
    const row = buildYearSheets(data).find((s) => s.name === 'Sales')!.rows[0]
    expect(row).toMatchObject({
      farm: 'North',
      harvest_date: '2026-03-10',
      sale_date: '2026-03-15',
      nuts: 1000,
      tons: null,
      rate: 12,
      gross: 12000,
      transport: 200,
      net: 11800,
      market: 'Local',
      buyer: 'Ravi',
      expected_at_sale: 10000,
      vs_market_pct: 20,
    })
  })

  it('expenses: one row per share, source from fertilizer log', () => {
    const data = base({
      expenses: [
        { id: 'e1', date: '2026-02-01', category: 'labour', amount: '300', notes: 'x', source: 'manual' },
        { id: 'e2', date: '2026-02-02', category: 'fertilizer', amount: '500', notes: null, source: 'fertilizer log' },
      ],
      shares: [
        { expense_id: 'e1', farm_id: F1, amount: '200' },
        { expense_id: 'e1', farm_id: F2, amount: '100' },
        { expense_id: 'e2', farm_id: F1, amount: '500' },
      ],
    })
    const rows = buildYearSheets(data).find((s) => s.name === 'Expenses')!.rows
    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatchObject({ date: '2026-02-01', total: 300, farm: 'North', farm_share: 200, source: 'manual' })
    expect(rows[2]).toMatchObject({ source: 'fertilizer log', farm_share: 500 })
  })

  it('fertilizer, pests, market rates map columns', () => {
    const data = base({
      fertilizer: [
        {
          date: '2026-05-01',
          farm_id: F1,
          fertilizer_name: 'FYM',
          unit: 'load',
          loads: '2',
          quantity_kg: '4000',
          n_kg: '20',
          p_kg: '8',
          k_kg: '20',
          cost: '4800',
          cost_per_nutrient_kg: '100',
        },
      ],
      pests: [{ date: '2026-06-01', farm_id: F2, pest_name: 'Mite', severity: 'high', remarks: 'bad' }],
      rates: [{ rate_type: 'whole_nut_per_nut', month: '2026-01-01', min_rate: '10', avg_rate: '11', max_rate: '12' }],
    })
    const sheets = buildYearSheets(data)
    expect(sheets.find((s) => s.name === 'Fertilizer')!.rows[0]).toMatchObject({
      farm: 'North',
      fertilizer: 'FYM',
      unit: 'load',
      loads: 2,
      kg: 4000,
      n_kg: 20,
      cost: 4800,
      cost_per_nutrient_kg: 100,
    })
    expect(sheets.find((s) => s.name === 'Pests')!.rows[0]).toMatchObject({
      farm: 'South',
      pest: 'Mite',
      severity: 'high',
      notes: 'bad',
    })
    expect(sheets.find((s) => s.name === 'Market rates (monthly)')!.rows[0]).toMatchObject({
      rate_type: 'whole_nut_per_nut',
      month: '2026-01',
      low: 10,
      avg: 11,
      high: 12,
    })
  })

  it('readMeRows has header facts and glossary', () => {
    const rows = readMeRows({ farmLabel: 'North', year: 2026, generatedAt: '2026-11-29 10:00 IST' })
    const text = rows.map((r) => `${r.item} ${r.detail}`).join('\n')
    for (const t of ['North', '2026', 'IST', '₹', 'mudi', '200', 'billable', 'sale date', 'quintal', 'Open-Meteo', '560/320/1200', 'P₂O₅']) {
      expect(text).toContain(t)
    }
  })
})

describe('harvestSheet', () => {
  const row = (o: Record<string, unknown> = {}) =>
    ({
      ...h({}),
      farm: 'North',
      ...o,
    }) as unknown as HarvestExportRow

  it('marks unsold with expected now, sold with gross/net', () => {
    const s = harvestSheet([
      row({ estimated_revenue: '9000' }),
      row({
        sale_id: 's',
        sale_date: '2026-03-12',
        sale_rate: '12',
        revenue: '12000',
        net_revenue: '11900',
        transport_cost: '100',
        market_name_sold: 'M',
        buyer: 'B',
        estimated_revenue: '8000',
      }),
    ])
    expect(s.name).toBe('Harvests')
    expect(s.rows[0]).toMatchObject({ sold: 'N', expected_now: 9000, gross: null, rate: null, large_mudi: 3, billable_nuts: 1000 })
    expect(s.rows[1]).toMatchObject({
      sold: 'Y',
      sale_date: '2026-03-12',
      rate: 12,
      rate_unit: '₹/nut',
      gross: 12000,
      transport: 100,
      net: 11900,
      expected_now: null,
    })
  })
})

describe('loadHarvests paging', () => {
  it('reads >5000 rows across pages, not truncated at 1000', async () => {
    const total = 5200
    let calls = 0
    const chain = (table: string): unknown => {
      const p: unknown = new Proxy(
        {},
        {
          get(_t, prop) {
            if (prop === 'range') {
              return (from: number, to: number) => {
                calls++
                const n = Math.max(0, Math.min(to, total - 1) - from + 1)
                return Promise.resolve({
                  data: Array.from({ length: n }, (_, i) => ({
                    id: `h${from + i}`,
                    farm_id: F1,
                    harvest_date: '2026-01-01',
                    method: 'mudi',
                    coconut_count: 1,
                  })),
                  error: null,
                })
              }
            }
            if (prop === 'then') {
              return (res: (v: unknown) => void) =>
                res({ data: table === 'farms' ? [{ id: F1, name: 'North' }] : [], error: null })
            }
            return () => p
          },
        },
      )
      return p
    }
    const supabase = { from: (t: string) => chain(t) } as never
    const rows = await loadHarvests(supabase, { from: '2026-01-01', to: '2026-12-31', farm: 'all', unsold: false })
    expect(rows).toHaveLength(total)
    expect(calls).toBe(6)
    expect(rows[0].farm).toBe('North')
  })
})

describe('geminiPrompt', () => {
  it('names sheets, year and farms', () => {
    const p = geminiPrompt({ year: 2026, farms: [{ name: 'North', acreage: 5, trees: 100 }] })
    for (const t of ['2026', 'North', '5 acres', '100 trees', 'Summary', 'Harvests', 'NPK vs target', 'Tamil Nadu', 'assumptions', '5 concrete actions']) {
      expect(p).toContain(t)
    }
  })
})

describe('geminiPrompt acreage', () => {
  it('omits acreage text when null or NaN', () => {
    for (const acreage of [null, NaN]) {
      const p = geminiPrompt({ year: 2026, farms: [{ name: 'North', acreage, trees: 100 }] })
      expect(p).toContain('- North: 100 trees')
      expect(p).not.toContain('acres')
      expect(p).not.toContain('NaN')
    }
  })
})

describe('Summary all-farms row', () => {
  it('is omitted for a single farm and kept for several or none', () => {
    const rows = (farms: YearData['farms']) => buildYearSheets(base({ farms })).find((s) => s.name === 'Summary')!.rows.map((r) => r.farm)
    expect(rows([{ id: F1, name: 'North', acreage: '5', trees: 100, active: true }])).toEqual(['North'])
    expect(rows(base().farms)).toEqual(['North', 'South', 'All farms'])
    expect(rows([])).toEqual(['All farms'])
  })
})
