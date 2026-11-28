import { describe, it, expect } from 'vitest'
import { saleSchema, buildSaleWrites } from '@/lib/validation/sale'

const base = { harvest_id: '2b1c9f4e-6f1a-4c53-8d7e-0a1b2c3d4e5f', sale_date: '2026-11-21', sale_rate: '15' }
const errs = (o: Record<string, unknown>) => {
  const r = saleSchema.safeParse({ ...base, ...o })
  return r.success ? {} : (r.error.flatten().fieldErrors as Record<string, string[]>)
}

describe('saleSchema', () => {
  it('blank transport defaults to 0; negative errors', () => {
    expect(saleSchema.parse({ ...base, transport_cost: '' }).transport_cost).toBe(0)
    expect(saleSchema.parse(base).transport_cost).toBe(0)
    expect(errs({ transport_cost: -5 }).transport_cost).toBeTruthy()
  })
  it('requires positive rate and a date', () => {
    expect(errs({ sale_rate: '' }).sale_rate).toBeTruthy()
    expect(errs({ sale_rate: 0 }).sale_rate).toBeTruthy()
    expect(errs({ sale_date: '' }).sale_date).toBeTruthy()
  })
  it('market pair needs a name', () => {
    expect(errs({ market_rate: 13 }).market_name).toBeTruthy()
  })
})

describe('buildSaleWrites', () => {
  it('maps input names to columns and builds sale_form market rate', () => {
    const input = saleSchema.parse({
      ...base,
      sale_market_name: 'Pollachi',
      buyer: 'Ravi',
      transport_cost: '500',
      sale_notes: 'ok',
      market_name: 'Kangayam',
      market_rate: '13',
    })
    expect(buildSaleWrites(input, 'mudi')).toEqual({
      sale: { sale_date: '2026-11-21', rate: 15, market_name: 'Pollachi', buyer: 'Ravi', transport_cost: 500, notes: 'ok' },
      marketRate: {
        market_name: 'Kangayam',
        date: '2026-11-21',
        rate_type: 'whole_nut_per_nut',
        rate: 13,
        source: 'sale_form',
      },
    })
  })
  it('no market pair gives null; ton type by method', () => {
    expect(buildSaleWrites(saleSchema.parse(base), 'ton').marketRate).toBeNull()
    const r = buildSaleWrites(saleSchema.parse({ ...base, market_name: 'X', market_rate: 9000 }), 'ton')
    expect(r.marketRate?.rate_type).toBe('dehusked_per_ton')
  })
})
