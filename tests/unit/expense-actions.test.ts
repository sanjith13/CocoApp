import { describe, it, expect, vi, beforeEach } from 'vitest'

const rpc = vi.hoisted(() => vi.fn())
const reval = vi.hoisted(() => vi.fn())

vi.mock('next/cache', () => ({ revalidatePath: reval }))
vi.mock('@/lib/supabase/server', () => ({ createServerClient: async () => ({ rpc }) }))

import { saveExpense } from '@/app/(app)/expenses/actions'

function form(entries: [string, string][]) {
  const f = new FormData()
  for (const [k, v] of entries) f.append(k, v)
  return f
}
const base: [string, string][] = [
  ['date', '2026-03-01'],
  ['category', 'Labour'],
  ['amount', '10000'],
  ['notes', ''],
  ['farm_id', 'a'],
  ['farm_id', 'b'],
  ['share_a', '5833.33'],
  ['share_b', '4166.67'],
]

beforeEach(() => {
  rpc.mockReset()
  reval.mockReset()
  rpc.mockResolvedValue({ data: 'new-id', error: null })
})

describe('saveExpense', () => {
  it('calls save_expense with the shares from the form and revalidates', async () => {
    const res = await saveExpense(null, form(base))
    expect(res).toEqual({ ok: true })
    expect(rpc).toHaveBeenCalledWith('save_expense', {
      p_date: '2026-03-01',
      p_category: 'labour',
      p_amount: 10000,
      p_notes: null,
      p_shares: [
        { farm_id: 'a', amount: 5833.33 },
        { farm_id: 'b', amount: 4166.67 },
      ],
    })
    expect(reval).toHaveBeenCalledWith('/expenses')
    expect(reval).toHaveBeenCalledWith('/dashboard')
  })

  it('does not call the RPC when validation fails', async () => {
    const res = await saveExpense(null, form(base.filter(([k]) => k !== 'farm_id')))
    expect(res).toMatchObject({ ok: false, fieldErrors: { farm_id: expect.any(Array) } })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('maps the sum error to fieldErrors.shares', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'shares must add up to the total' } })
    const res = await saveExpense(null, form(base))
    expect(res).toMatchObject({ ok: false, fieldErrors: { shares: [expect.stringContaining('add up')] } })
  })

  it.each(['farm not found', 'choose at least one farm', 'a farm appears twice'])('maps "%s" to fieldErrors.farm_id', async (message) => {
    rpc.mockResolvedValue({ data: null, error: { message } })
    const res = await saveExpense(null, form(base))
    expect(res).toMatchObject({ ok: false, fieldErrors: { farm_id: [expect.any(String)] } })
  })

  it('returns a generic error for unknown RPC errors', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'kaboom' } })
    const res = await saveExpense(null, form(base))
    expect(res).toMatchObject({ ok: false, error: expect.any(String) })
    expect((res as { fieldErrors?: unknown }).fieldErrors).toBeUndefined()
    expect(reval).not.toHaveBeenCalled()
  })
})
