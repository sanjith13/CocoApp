import { describe, it, expect } from 'vitest'
import { mergeMarketNames } from '@/lib/validation/market'
import { harvestSchema, buildHarvestWrites } from '@/lib/validation/harvest'

const base = { farm_id: 'f1', harvest_date: '2026-11-20' }
const parse = (o: Record<string, unknown>) => harvestSchema.safeParse({ ...base, ...o })
const errs = (o: Record<string, unknown>) => {
  const r = parse(o)
  return r.success ? {} : (r.error.flatten().fieldErrors as Record<string, string[]>)
}

describe('harvestSchema grades', () => {
  it('requires some mudi when all grades are blank', () => {
    expect(errs({ method: 'mudi' }).large_mudi).toEqual(['Enter Large or Small mudi'])
  })
  it('rejects a lone loose small nut (zero billable nuts)', () => {
    expect(errs({ method: 'mudi', small_loose: '1' }).large_mudi).toEqual(['Enter Large or Small mudi'])
  })
  it('accepts large only, small only, or both', () => {
    expect(parse({ method: 'mudi', large_mudi: 10 }).success).toBe(true)
    expect(parse({ method: 'mudi', small_mudi: 2.5 }).success).toBe(true)
    expect(parse({ method: 'mudi', large_mudi: 10, small_mudi: 2, large_loose: 5, small_loose: 3 }).success).toBe(true)
  })
  it('loose nuts must be 0..199 for both grades', () => {
    expect(errs({ method: 'mudi', large_mudi: 1, small_loose: 200 }).small_loose).toEqual(['Must be under 200'])
    expect(errs({ method: 'mudi', large_mudi: 1, large_loose: 200 }).large_loose).toEqual(['Must be under 200'])
    expect(parse({ method: 'mudi', large_mudi: 1, large_loose: 199, small_loose: 199 }).success).toBe(true)
    expect(parse({ method: 'mudi', large_mudi: 1, large_loose: -1 }).success).toBe(false)
  })
  it('enforces 0.5 steps on mudi counts', () => {
    expect(parse({ method: 'mudi', large_mudi: 10.5 }).success).toBe(true)
    expect(parse({ method: 'mudi', large_mudi: 10.3 }).success).toBe(false)
    expect(parse({ method: 'mudi', large_mudi: 1, small_mudi: 0.3 }).success).toBe(false)
  })
  it('mudi method rejects weight_ton', () => {
    expect(parse({ method: 'mudi', large_mudi: 10, weight_ton: 1 }).success).toBe(false)
  })
  it('ton method needs weight and rejects grades', () => {
    expect(parse({ method: 'ton', weight_ton: '1.234' }).success).toBe(true)
    expect(parse({ method: 'ton', weight_ton: 1.2345 }).success).toBe(false)
    expect(parse({ method: 'ton', weight_ton: '' }).success).toBe(false)
    expect(errs({ method: 'ton', weight_ton: 1, small_mudi: 1 }).small_mudi).toBeTruthy()
    expect(errs({ method: 'ton', weight_ton: 1, large_loose: 5 }).large_loose).toBeTruthy()
    expect(parse({ method: 'ton', weight_ton: 1, large_mudi: '', small_loose: 0 }).success).toBe(true)
  })
})

describe('harvestSchema sold_today', () => {
  const sold = { method: 'mudi', large_mudi: 10, sold_today: 'on' }
  it('requires sale rate and date', () => {
    expect(errs({ ...sold }).sale_rate).toBeTruthy()
    expect(errs({ ...sold, sale_rate: 15 }).sale_date).toBeTruthy()
    expect(parse({ ...sold, sale_rate: 15, sale_date: '2026-11-20' }).success).toBe(true)
  })
  it('rejects zero rate and negative transport', () => {
    expect(errs({ ...sold, sale_rate: 0, sale_date: '2026-11-20' }).sale_rate).toBeTruthy()
    expect(errs({ ...sold, sale_rate: 15, sale_date: '2026-11-20', transport_cost: -1 }).transport_cost).toBeTruthy()
  })
  it('rejects sale date before harvest date', () => {
    expect(errs({ ...sold, sale_rate: 15, sale_date: '2026-11-19' }).sale_date).toBeTruthy()
  })
  it('ignores sale fields when not sold_today', () => {
    expect(parse({ method: 'mudi', large_mudi: 10 }).success).toBe(true)
  })
})

describe('harvestSchema market pair', () => {
  const m = { method: 'mudi', large_mudi: 10 }
  it('rate without name errors on market_name', () => {
    expect(errs({ ...m, market_rate: 13 }).market_name).toBeTruthy()
  })
  it('neither gives null market rate', () => {
    expect(buildHarvestWrites(harvestSchema.parse({ ...base, ...m })).marketRate).toBeNull()
  })
})

describe('buildHarvestWrites', () => {
  const build = (o: Record<string, unknown>) => buildHarvestWrites(harvestSchema.parse({ ...base, ...o }))
  it('mudi harvest row has grades and no weight', () => {
    const { harvest, sale } = build({ method: 'mudi', large_mudi: 10, small_mudi: 1, small_loose: 15 })
    expect(harvest).toEqual({
      farm_id: 'f1',
      harvest_date: '2026-11-20',
      method: 'mudi',
      large_mudi: 10,
      large_loose: 0,
      small_mudi: 1,
      small_loose: 15,
      weight_ton: null,
      notes: null,
    })
    expect(sale).toBeNull()
  })
  it('ton harvest zeroes grades', () => {
    const { harvest } = build({ method: 'ton', weight_ton: 2.5 })
    expect(harvest).toMatchObject({ large_mudi: 0, large_loose: 0, small_mudi: 0, small_loose: 0, weight_ton: 2.5 })
  })
  it('sold_today builds sale row; sale rate never reaches marketRate', () => {
    const { sale, marketRate } = build({
      method: 'mudi',
      large_mudi: 10,
      sold_today: 'on',
      sale_rate: 15,
      sale_date: '2026-11-21',
      sale_market_name: 'Pollachi',
      buyer: 'Ravi',
      transport_cost: 500,
      sale_notes: 'n',
    })
    expect(sale).toEqual({
      sale_date: '2026-11-21',
      rate: 15,
      market_name: 'Pollachi',
      buyer: 'Ravi',
      transport_cost: 500,
      notes: 'n',
    })
    expect(marketRate).toBeNull()
  })
  it('market pair gives harvest_form market rate by method', () => {
    expect(build({ method: 'mudi', large_mudi: 10, market_rate: 13, market_name: 'Kangayam' }).marketRate).toEqual({
      market_name: 'Kangayam',
      date: '2026-11-20',
      rate_type: 'whole_nut_per_nut',
      rate: 13,
      source: 'harvest_form',
    })
    expect(build({ method: 'ton', weight_ton: 1, market_rate: 9000, market_name: 'X' }).marketRate?.rate_type).toBe(
      'dehusked_per_ton',
    )
  })
})

describe('mergeMarketNames', () => {
  it('lists default markets first and dedupes recent names case-insensitively', () => {
    expect(mergeMarketNames([])).toEqual(['Kangayam', 'Pollachi', 'Udumalpet'])
    expect(mergeMarketNames(['pollachi', 'Erode', 'Erode', ' '])).toEqual(['Kangayam', 'Pollachi', 'Udumalpet', 'Erode'])
  })
})
