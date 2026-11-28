import { buildHarvestSection } from '@/lib/reports/snapshot'
import { harvestRows } from '@/lib/reports/format'
import { renderPrompt } from '@/lib/reports/prompt'
import type { ReportSnapshot } from '@/lib/reports/snapshot'

const soldRow = {
  harvest_date: '2025-03-10', method: 'mudi', quantity: 10000, large_mudi: 40, large_loose: 0, small_mudi: 20,
  small_loose: 15, sale_id: 's1', sale_date: '2025-03-12', sale_rate: 3, market_name_sold: 'Pollachi',
  buyer: 'Ravi', transport_cost: 500, revenue: 30000, net_revenue: 29500, estimated_revenue: null,
  expected_at_sale: 28000, change_pct: 5,
}

describe('buildHarvestSection', () => {
  it('sold mudi harvest has sale, grades, mudi quantity and nuts', () => {
    const s = buildHarvestSection(soldRow, { large_mudi: 30, small_mudi: 10, weight_ton: null })
    expect(s.sale).toEqual({
      date: '2025-03-12', rate: 3, market: 'Pollachi', buyer: 'Ravi', transport: 500, gross: 30000, net: 29500,
      expectedAtSale: 28000,
    })
    expect(s.grades).toEqual({ largeMudi: 40, largeLoose: 0, smallMudi: 20, smallLoose: 15 })
    expect(s.quantity).toBe(60)
    expect(s.nuts).toBe(10000)
    expect(s.previous).toEqual({ quantity: 40, unit: 'mudi' })
    expect(s.rate).toBe(3)
    expect(s.revenue).toBe(30000)
  })
  it('unsold ton harvest has null sale and no grades', () => {
    const s = buildHarvestSection(
      { harvest_date: '2025-03-10', method: 'ton', quantity: 2.5, sale_id: null, estimated_revenue: 100 },
      { large_mudi: 0, small_mudi: 0, weight_ton: 2 },
    )
    expect(s.sale).toBeNull()
    expect(s.grades).toBeUndefined()
    expect(s.quantity).toBe(2.5)
    expect(s.previous).toEqual({ quantity: 2, unit: 'ton' })
  })
})

const oldSnap = ({
  harvest: { date: '2024-01-10', method: 'mudi', quantity: 120, unit: 'mudi', nuts: 24000, previous: null, changePct: null, rate: 2.5, revenue: 60000, estimatedRevenue: null },
} as unknown as { harvest: ReportSnapshot['harvest'] }).harvest

describe('old snapshots', () => {
  it('harvestRows handles missing grades/sale', () => {
    const rows = harvestRows(oldSnap)
    expect(rows.find((r) => r.k === 'Revenue')?.v).toContain('60,000')
    expect(rows.some((r) => r.k === 'Grades')).toBe(false)
  })
  it('harvestRows shows grades and sale for new snapshots', () => {
    const h = buildHarvestSection(soldRow, null)
    const rows = harvestRows(h)
    expect(rows.find((r) => r.k === 'Grades')).toBeTruthy()
    expect(rows.find((r) => r.k === 'Buyer')?.v).toBe('Ravi')
    expect(rows.find((r) => r.k === 'Net revenue')?.v).toContain('29,500')
  })
  it('prompt mentions buyer and sale date when sold, nothing for old', () => {
    const base = { farm: { name: 'F', location: null, acreage: 1, soilType: null, trees: null, varieties: [] },
      weather: { avgTemp: null, totalRain: null, avgHumidity: null, climateClass: null, heatwave: false, heavyRain: false, daysWithData: 0, daysInPeriod: 0 },
      fertilizer: { used: [], nKg: 0, pKg: 0, kKg: 0, nPerTreeKg: null, pPerTreeKg: null, kPerTreeKg: null },
      pests: [], market: { wholeNut: null, dehusked: null, copra: null }, period: { start: 'a', end: 'b' } }
    const sold = renderPrompt({ ...base, harvest: buildHarvestSection(soldRow, null) } as ReportSnapshot)
    expect(sold).toContain('Ravi')
    expect(sold).toContain('2025-03-12')
    const old = renderPrompt({ ...base, harvest: oldSnap } as ReportSnapshot)
    expect(old).not.toContain('Sold')
  })
})
