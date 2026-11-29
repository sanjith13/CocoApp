import { describe, it, expect } from 'vitest'
import { NPK_DEFAULT_G, previewApplication, progressPct, progressState, summarizeCost } from '@/lib/domain/fertilizer'

const manure = { unit: 'load' as const, kg_per_load: 2000, n_pct: 1, p_pct: 0.5, k_pct: 1 }
const urea = { unit: 'kg' as const, kg_per_load: null, n_pct: 46, p_pct: 0, k_pct: 0 }

describe('previewApplication', () => {
  it('load: kg, cost, nutrients, cost per nutrient', () => {
    const r = previewApplication(manure, { loads: 1.5, price_per_load: 1000 })!
    expect(r.kg).toBe(3000)
    expect(r.cost).toBe(1500)
    expect(r.n).toBeCloseTo(30)
    expect(r.p).toBeCloseTo(15)
    expect(r.k).toBeCloseTo(30)
    expect(r.costPerNutrient).toBeCloseTo(1500 / 75)
  })
  it('load: rounds cost to 2 decimals; zero price gives 0 cost', () => {
    expect(previewApplication(manure, { loads: 1.01, price_per_load: 0.333 })!.cost).toBe(0.34)
    expect(previewApplication(manure, { loads: 1, price_per_load: 0 })!.cost).toBe(0)
  })
  it('load: null when loads missing or non-positive or price missing', () => {
    expect(previewApplication(manure, {})).toBeNull()
    expect(previewApplication(manure, { loads: 0, price_per_load: 5 })).toBeNull()
    expect(previewApplication(manure, { loads: 1 })).toBeNull()
  })
  it('kg: cost optional; costPerNutrient null without cost', () => {
    const a = previewApplication(urea, { quantity_kg: 100 })!
    expect(a).toMatchObject({ kg: 100, cost: null, costPerNutrient: null })
    expect(a.n).toBeCloseTo(46)
    const b = previewApplication(urea, { quantity_kg: 100, cost: 920 })!
    expect(b.costPerNutrient).toBeCloseTo(20)
  })
  it('kg: null when quantity missing or non-positive', () => {
    expect(previewApplication(urea, {})).toBeNull()
    expect(previewApplication(urea, { quantity_kg: 0 })).toBeNull()
  })
  it('costPerNutrient null when nutrients are 0', () => {
    const f = { unit: 'kg' as const, kg_per_load: null, n_pct: 0, p_pct: 0, k_pct: 0 }
    expect(previewApplication(f, { quantity_kg: 10, cost: 50 })!.costPerNutrient).toBeNull()
  })
  it('load type without kg_per_load gives null', () => {
    expect(previewApplication({ ...manure, kg_per_load: null }, { loads: 1, price_per_load: 1 })).toBeNull()
  })
})

describe('progress', () => {
  it('defaults', () => expect(NPK_DEFAULT_G).toEqual({ n: 560, p: 320, k: 1200 }))
  it('progressPct', () => {
    expect(progressPct(50, 100)).toBe(50)
    expect(progressPct(10, 0)).toBeNull()
    expect(progressPct(10, null)).toBeNull()
  })
  it('progressState', () => {
    expect(progressState(99.9)).toBe('low')
    expect(progressState(100)).toBe('met')
    expect(progressState(150)).toBe('met')
    expect(progressState(150.1)).toBe('over')
  })
})

describe('summarizeCost', () => {
  const r = (fertilizer_name: string, n: number, cost: number | null) => ({ fertilizer_name, n_kg: n, p_kg: 0, k_kg: 0, cost })
  it('groups, sorts cheapest first, excludes uncosted rows from rate', () => {
    const out = summarizeCost([r('A', 10, 100), r('A', 10, null), r('B', 10, 50), r('C', 5, null)])
    expect(out.map((x) => x.name)).toEqual(['B', 'A', 'C'])
    expect(out[1]).toEqual({ name: 'A', nutrientKg: 20, cost: 100, costPerNutrientKg: 10 })
    expect(out[2].costPerNutrientKg).toBeNull()
  })
  it('empty', () => expect(summarizeCost([])).toEqual([]))
})
