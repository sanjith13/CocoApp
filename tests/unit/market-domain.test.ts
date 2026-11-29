import { distinctMonthCount, monthRangeLabel, pctVs, sellRateTypes, seasonalHint, unsoldSummary } from '@/lib/domain/market'

const flat = (v = 100) => Array.from({ length: 12 }, (_, i) => ({ cal_month: i + 1, avg_rate: v, months: 1 }))

describe('monthRangeLabel', () => {
  it('formats ranges and wraps', () => {
    expect(monthRangeLabel(1, 3)).toBe('Jan–Mar')
    expect(monthRangeLabel(11, 1)).toBe('Nov–Jan')
  })
})

describe('pctVs', () => {
  it('computes percent difference', () => {
    expect(pctVs(110, 100)).toBeCloseTo(10)
    expect(pctVs(90, 100)).toBeCloseTo(-10)
  })
  it('is null-safe', () => {
    expect(pctVs(null, 100)).toBeNull()
    expect(pctVs(100, null)).toBeNull()
    expect(pctVs(100, 0)).toBeNull()
  })
})

describe('seasonalHint', () => {
  it('returns null under 12 distinct months', () => {
    expect(seasonalHint(flat(), 100, 11)).toBeNull()
  })
  it('finds best and worst windows', () => {
    const rows = flat().map((r) =>
      [3, 4, 5].includes(r.cal_month) ? { ...r, avg_rate: 120 } : [9, 10, 11].includes(r.cal_month) ? { ...r, avg_rate: 80 } : r,
    )
    const avg = rows.reduce((s, r) => s + r.avg_rate, 0) / 12
    const h = seasonalHint(rows, avg, 12)!
    expect(h.best!.from).toBe(3)
    expect(h.best!.to).toBe(5)
    expect(h.best!.pct).toBeGreaterThan(5)
    expect(h.worst).toMatchObject({ from: 9, to: 11 })
    expect(h.worst!.pct).toBeLessThan(-5)
  })
  it('wraps Dec to Jan', () => {
    const rows = flat().map((r) => ([12, 1, 2].includes(r.cal_month) ? { ...r, avg_rate: 130 } : r))
    const avg = rows.reduce((s, r) => s + r.avg_rate, 0) / 12
    expect(seasonalHint(rows, avg, 12)!.best).toMatchObject({ from: 12, to: 2 })
  })
  it('omits windows under the 5% threshold', () => {
    const rows = flat().map((r) => (r.cal_month === 6 ? { ...r, avg_rate: 103 } : r))
    expect(seasonalHint(rows, 100, 12)).toEqual({})
  })
  it('rounds pct to one decimal and includes exactly 5%', () => {
    const rows = flat().map((r) => ([1, 2, 3].includes(r.cal_month) ? { ...r, avg_rate: 105 } : r))
    expect(seasonalHint(rows, 100, 12)).toEqual({ best: { from: 1, to: 3, pct: 5 } })
    const r2 = flat().map((r) => ([1, 2, 3].includes(r.cal_month) ? { ...r, avg_rate: 107.77 } : r))
    expect(seasonalHint(r2, 100, 12)!.best!.pct).toBe(7.8)
  })
  it('skips windows with missing months and handles zero average', () => {
    const rows = flat().filter((r) => r.cal_month !== 2).map((r) => (r.cal_month === 1 ? { ...r, avg_rate: 300 } : r))
    expect(seasonalHint(rows, 100, 12)!.best?.from).not.toBe(12)
    expect(seasonalHint(flat(), 0, 12)).toBeNull()
  })
  it('ties go to the earliest start', () => {
    const rows = flat().map((r) => ([1, 2, 3, 4].includes(r.cal_month) ? { ...r, avg_rate: 120 } : r))
    expect(seasonalHint(rows, 100, 12)!.best).toMatchObject({ from: 1, to: 3 })
  })
})

describe('unsoldSummary', () => {
  const avg = { whole_nut_per_nut: 10, dehusked_per_ton: 20000 }
  it('summarises lots', () => {
    const s = unsoldSummary(
      [
        { method: 'mudi', quantity: 1000, estimated_revenue: 9000, farm_name: 'A' },
        { method: 'ton', quantity: 2, estimated_revenue: null, farm_name: 'B' },
      ],
      avg,
    )
    expect(s).toEqual({ lots: 2, nuts: 1000, tons: 2, valueNow: 9000, valueAtYearAvg: 50000 })
  })
  it('is null-safe', () => {
    expect(unsoldSummary([], avg)).toEqual({ lots: 0, nuts: 0, tons: 0, valueNow: null, valueAtYearAvg: null })
    const s = unsoldSummary(
      [{ method: 'mudi', quantity: 5, estimated_revenue: null, farm_name: 'A' }],
      { whole_nut_per_nut: null, dehusked_per_ton: 1 },
    )
    expect(s.valueNow).toBeNull()
    expect(s.valueAtYearAvg).toBeNull()
  })
})

describe('distinctMonthCount / sellRateTypes', () => {
  it('counts distinct year-months', () => {
    expect(distinctMonthCount([{ month: '2026-01-01' }, { month: '2026-01-01' }, { month: '2026-02-01' }, { month: null }])).toBe(2)
    expect(distinctMonthCount([])).toBe(0)
  })
  it('picks types for unsold lots, else both with data', () => {
    const avail = new Set(['whole_nut_per_nut', 'dehusked_per_ton', 'copra_per_kg'])
    expect(sellRateTypes([{ method: 'mudi' }], avail)).toEqual(['whole_nut_per_nut'])
    expect(sellRateTypes([{ method: 'ton' }, { method: 'mudi' }], avail)).toEqual(['whole_nut_per_nut', 'dehusked_per_ton'])
    expect(sellRateTypes([], avail)).toEqual(['whole_nut_per_nut', 'dehusked_per_ton'])
    expect(sellRateTypes([], new Set(['copra_per_kg']))).toEqual([])
    expect(sellRateTypes([{ method: 'ton' }], new Set(['whole_nut_per_nut']))).toEqual([])
  })
})
