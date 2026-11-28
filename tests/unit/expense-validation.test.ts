import { z } from 'zod'
import { expenseSchema } from '@/lib/validation/expense'

const base = { date: '2026-03-01', category: 'Labour', notes: '' }
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const errs = (r: { success: false; error: z.ZodError }) => z.flattenError(r.error).fieldErrors as Record<string, string[]>

describe('expenseSchema shares', () => {
  it('uses the full amount for a single farm without a share field', () => {
    const r = expenseSchema.safeParse({ ...base, amount: '100', farm_id: [A] })
    expect(r.success && r.data.shares).toEqual([{ farm_id: A, amount: 100 }])
    expect(r.success && r.data.category).toBe('labour')
  })
  it('accepts shares that add up', () => {
    const r = expenseSchema.safeParse({ ...base, amount: '10000', farm_id: [A, B], ['share_' + A]: '5833.33', ['share_' + B]: '4166.67' })
    expect(r.success && r.data.shares).toEqual([
      { farm_id: A, amount: 5833.33 },
      { farm_id: B, amount: 4166.67 },
    ])
  })
  it('rejects no farm', () => {
    for (const farm_id of [[], undefined]) {
      const r = expenseSchema.safeParse({ ...base, amount: '100', farm_id })
      expect(!r.success && errs(r).farm_id).toContain('Choose at least one farm')
    }
  })
  it('rejects a sum mismatch', () => {
    const r = expenseSchema.safeParse({ ...base, amount: '100', farm_id: [A, B], ['share_' + A]: '60', ['share_' + B]: '30' })
    expect(!r.success && errs(r).shares).toContain('Shares must add up to the total')
  })
  it('rejects negative or 3-decimal shares', () => {
    expect(expenseSchema.safeParse({ ...base, amount: '100', farm_id: [A, B], ['share_' + A]: '-10', ['share_' + B]: '110' }).success).toBe(false)
    expect(expenseSchema.safeParse({ ...base, amount: '100', farm_id: [A, B], ['share_' + A]: '50.005', ['share_' + B]: '49.995' }).success).toBe(false)
  })
  it('dedupes repeated farm ids', () => {
    const r = expenseSchema.safeParse({ ...base, amount: '100', farm_id: [A, A] })
    expect(r.success && r.data.shares).toEqual([{ farm_id: A, amount: 100 }])
  })
  it('still validates amount and category', () => {
    expect(expenseSchema.safeParse({ ...base, amount: '0', farm_id: [A] }).success).toBe(false)
    expect(expenseSchema.safeParse({ ...base, category: ' ', amount: '5', farm_id: [A] }).success).toBe(false)
  })
})
