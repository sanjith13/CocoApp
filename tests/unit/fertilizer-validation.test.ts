import { describe, it, expect } from 'vitest'
import { applicationIdSchema } from '@/lib/validation/fertilizer-effect'
import { applicationSchema, builtinFertilizerSchema, fertilizerSchema } from '@/lib/validation/fertilizer'

test('application id must be a uuid', () => {
  expect(applicationIdSchema.safeParse('nope').success).toBe(false)
  expect(applicationIdSchema.safeParse('123e4567-e89b-12d3-a456-426614174000').success).toBe(true)
})

test('application requires positive kg; blank is Required', () => {
  const base = { farm_id: 'f', date: '2026-03-01', fertilizer_id: 'x' }
  expect(applicationSchema.safeParse({ ...base, quantity_kg: '' }).success).toBe(false)
  expect(applicationSchema.safeParse({ ...base, quantity_kg: '0' }).success).toBe(false)
  expect(applicationSchema.safeParse({ ...base, quantity_kg: '50' }).success).toBe(true)
})

test('fertilizer pct bounded 0-100', () => {
  expect(fertilizerSchema.safeParse({ name: 'A', n_pct: '101' }).success).toBe(false)
  expect(fertilizerSchema.safeParse({ name: 'A', n_pct: '10' }).success).toBe(true)
})

type Res = { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }
const errFor = (r: Res, field: string) => r.error?.issues.find((i) => i.path[0] === field)?.message
const appBase = { farm_id: 'f', date: '2026-03-01', fertilizer_id: 'x' }

describe('application unit rules', () => {
  it('load: requires loads and price with friendly errors', () => {
    const r = applicationSchema.safeParse({ ...appBase, unit: 'load', loads: '', price_per_load: '' })
    expect(r.success).toBe(false)
    expect(errFor(r, 'loads')).toBe('Enter loads')
    expect(errFor(r, 'price_per_load')).toBe('Enter price per load')
  })
  it('load: accepts fractional loads and zero price', () => {
    const r = applicationSchema.safeParse({ ...appBase, unit: 'load', loads: '1.5', price_per_load: '0' })
    expect(r.success).toBe(true)
    if (r.success) expect(r.data).toMatchObject({ unit: 'load', loads: 1.5, price_per_load: 0, quantity_kg: null, cost: null })
  })
  it('load: rejects zero loads, 3 decimals, negative price', () => {
    expect(applicationSchema.safeParse({ ...appBase, unit: 'load', loads: '0', price_per_load: '5' }).success).toBe(false)
    expect(applicationSchema.safeParse({ ...appBase, unit: 'load', loads: '1.234', price_per_load: '5' }).success).toBe(false)
    expect(applicationSchema.safeParse({ ...appBase, unit: 'load', loads: '1', price_per_load: '-1' }).success).toBe(false)
  })
  it('load: quantity_kg and cost must be blank', () => {
    const r = applicationSchema.safeParse({ ...appBase, unit: 'load', loads: '1', price_per_load: '5', quantity_kg: '10' })
    expect(r.success).toBe(false)
    expect(errFor(r, 'quantity_kg')).toBeTruthy()
    expect(applicationSchema.safeParse({ ...appBase, unit: 'load', loads: '1', price_per_load: '5', cost: '5' }).success).toBe(false)
  })
  it('kg: loads or price present is an error', () => {
    const r = applicationSchema.safeParse({ ...appBase, unit: 'kg', quantity_kg: '50', loads: '2' })
    expect(r.success).toBe(false)
    expect(errFor(r, 'loads')).toBeTruthy()
    expect(applicationSchema.safeParse({ ...appBase, unit: 'kg', quantity_kg: '50', price_per_load: '2' }).success).toBe(false)
  })
  it('kg: quantity required, cost optional >= 0 with 2 decimals', () => {
    expect(applicationSchema.safeParse({ ...appBase, unit: 'kg', quantity_kg: '' }).success).toBe(false)
    const ok = applicationSchema.safeParse({ ...appBase, unit: 'kg', quantity_kg: '50', cost: '' })
    expect(ok.success).toBe(true)
    if (ok.success) expect(ok.data).toMatchObject({ cost: null, loads: null, price_per_load: null })
    expect(applicationSchema.safeParse({ ...appBase, unit: 'kg', quantity_kg: '50', cost: '12.5' }).success).toBe(true)
    expect(applicationSchema.safeParse({ ...appBase, unit: 'kg', quantity_kg: '50', cost: '-1' }).success).toBe(false)
    expect(applicationSchema.safeParse({ ...appBase, unit: 'kg', quantity_kg: '50', cost: '1.234' }).success).toBe(false)
  })
  it('rejects unknown unit', () => {
    expect(applicationSchema.safeParse({ ...appBase, unit: 'bag', quantity_kg: '5' }).success).toBe(false)
  })
})

describe('fertilizer master unit', () => {
  it('defaults to kg with null kg_per_load', () => {
    const r = fertilizerSchema.safeParse({ name: 'A', n_pct: '1' })
    expect(r.success).toBe(true)
    if (r.success) expect(r.data).toMatchObject({ unit: 'kg', kg_per_load: null, name_ta: null })
  })
  it('load requires kg_per_load > 0', () => {
    const r = fertilizerSchema.safeParse({ name: 'A', unit: 'load', kg_per_load: '' })
    expect(r.success).toBe(false)
    expect(errFor(r, 'kg_per_load')).toBeTruthy()
    expect(fertilizerSchema.safeParse({ name: 'A', unit: 'load', kg_per_load: '0' }).success).toBe(false)
    const ok = fertilizerSchema.safeParse({ name: 'A', unit: 'load', kg_per_load: '2000', name_ta: ' Tamil ' })
    expect(ok.success).toBe(true)
    if (ok.success) expect(ok.data).toMatchObject({ kg_per_load: 2000, name_ta: 'Tamil' })
  })
  it('kg ignores kg_per_load (null)', () => {
    const r = fertilizerSchema.safeParse({ name: 'A', unit: 'kg', kg_per_load: '5' })
    expect(r.success).toBe(true)
    if (r.success) expect(r.data.kg_per_load).toBeNull()
  })
})

describe('builtin fertilizer schema', () => {
  const base = { id: '123e4567-e89b-42d3-a456-426614174000', n_pct: '1', p_pct: '1', k_pct: '1' }
  it('requires n/p/k', () => {
    expect(builtinFertilizerSchema.safeParse(base).success).toBe(true)
    for (const f of ['n_pct', 'p_pct', 'k_pct'] as const) {
      const rest: Record<string, string> = { ...base }
      delete rest[f]
      expect(builtinFertilizerSchema.safeParse(rest).success).toBe(false)
      expect(builtinFertilizerSchema.safeParse({ ...base, [f]: '' }).success).toBe(false)
    }
  })
  it('accepts name_ta and caps kg_per_load', () => {
    const r = builtinFertilizerSchema.safeParse({ ...base, name_ta: ' TA ' })
    expect(r.success).toBe(true)
    if (r.success) expect(r.data.name_ta).toBe('TA')
    expect(builtinFertilizerSchema.safeParse({ ...base, kg_per_load: '9999' }).success).toBe(true)
    expect(builtinFertilizerSchema.safeParse({ ...base, kg_per_load: '10000' }).success).toBe(false)
  })
})

describe('numeric limits', () => {
  const load = { ...appBase, unit: 'load', loads: '1', price_per_load: '1' }
  it('caps loads, price, kg, cost', () => {
    expect(applicationSchema.safeParse({ ...load, loads: '10000' }).success).toBe(true)
    expect(applicationSchema.safeParse({ ...load, loads: '10001' }).success).toBe(false)
    expect(applicationSchema.safeParse({ ...load, price_per_load: '10000000' }).success).toBe(true)
    expect(applicationSchema.safeParse({ ...load, price_per_load: '10000001' }).success).toBe(false)
    const kg = { ...appBase, unit: 'kg', quantity_kg: '1' }
    expect(applicationSchema.safeParse({ ...kg, quantity_kg: '99999999' }).success).toBe(true)
    expect(applicationSchema.safeParse({ ...kg, quantity_kg: '100000000' }).success).toBe(false)
    expect(applicationSchema.safeParse({ ...kg, cost: '99999999' }).success).toBe(true)
    expect(applicationSchema.safeParse({ ...kg, cost: '100000000' }).success).toBe(false)
  })
  it('caps kg_per_load at 9999', () => {
    expect(fertilizerSchema.safeParse({ name: 'A', unit: 'load', kg_per_load: '9999' }).success).toBe(true)
    expect(fertilizerSchema.safeParse({ name: 'A', unit: 'load', kg_per_load: '10000' }).success).toBe(false)
  })
})
