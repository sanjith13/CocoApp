import { describe, it, expect, vi, beforeEach } from 'vitest'

const gen = vi.hoisted(() => vi.fn())
const redirectMock = vi.hoisted(() =>
  vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`)
  }),
)
const state = vi.hoisted(() => ({
  harvest: { method: 'mudi' } as { method: string } | null,
  existingSale: null as { id: string } | null,
  calls: [] as { table: string; op: string; arg?: unknown; eqs: unknown[][] }[],
  errors: {} as Record<string, { code?: string; message: string }>,
}))

vi.mock('next/navigation', () => ({ redirect: redirectMock }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/reports/generate', () => ({ generateReportsAround: gen }))
vi.mock('@/lib/supabase/server', () => ({
  createServerClient: async () => ({
    from(table: string) {
      const q: Record<string, unknown> = {}
      let op = 'select'
      let rec: (typeof state.calls)[number] | null = null
      const mut = (name: string) => (arg?: unknown) => {
        op = name
        rec = { table, op: name, arg, eqs: [] }
        state.calls.push(rec)
        return q
      }
      Object.assign(q, {
        select: () => q,
        eq: (...a: unknown[]) => {
          rec?.eqs.push(a)
          return q
        },
        update: mut('update'),
        delete: mut('delete'),
        insert: mut('insert'),
        maybeSingle: async () => ({
          data: table === 'harvests' ? state.harvest : table === 'sales' ? state.existingSale : null,
          error: null,
        }),
        then: (f: (v: unknown) => unknown) => f({ data: null, error: state.errors[`${table}.${op}`] ?? null }),
      })
      return q
    },
  }),
}))

import { saveSale, deleteSale } from '@/app/(app)/harvests/[id]/sale-actions'

const HID = '11111111-1111-4111-8111-111111111111'
function form(over: Record<string, string> = {}) {
  const f = new FormData()
  const base = { harvest_id: HID, sale_date: '2026-02-12', sale_rate: '15', ...over }
  for (const [k, v] of Object.entries(base)) f.set(k, v)
  return f
}
const redirectOf = async (p: Promise<unknown>) => {
  try {
    await p
  } catch (e) {
    return (e as Error).message
  }
}

beforeEach(() => {
  gen.mockReset()
  gen.mockResolvedValue(undefined)
  redirectMock.mockClear()
  state.harvest = { method: 'mudi' }
  state.existingSale = null
  state.calls = []
  state.errors = {}
})

describe('saveSale', () => {
  it('inserts a sale, regenerates reports and redirects to the harvest', async () => {
    const msg = await redirectOf(saveSale(null, form()))
    expect(msg).toBe(`REDIRECT:/harvests/${HID}`)
    const ins = state.calls.find((c) => c.table === 'sales' && c.op === 'insert')
    expect(ins?.arg).toMatchObject({ rate: 15, harvest_id: HID })
    expect(gen).toHaveBeenCalledWith(expect.anything(), { harvestId: HID })
  })

  it('updates when the harvest already has a sale', async () => {
    state.existingSale = { id: 's1' }
    await redirectOf(saveSale(null, form()))
    expect(state.calls.some((c) => c.table === 'sales' && c.op === 'update')).toBe(true)
    expect(state.calls.some((c) => c.table === 'sales' && c.op === 'insert')).toBe(false)
  })

  it('writes a sale_form market row with the method rate type', async () => {
    state.harvest = { method: 'ton' }
    await redirectOf(saveSale(null, form({ market_name: 'Pollachi', market_rate: '9000' })))
    const ins = state.calls.find((c) => c.table === 'market_rates' && c.op === 'insert')
    expect(ins?.arg).toMatchObject({ source: 'sale_form', rate_type: 'dehusked_per_ton', rate: 9000, harvest_id: HID })
  })

  it('returns an error when the harvest is not found', async () => {
    state.harvest = null
    const res = await saveSale(null, form())
    expect(res.ok).toBe(false)
    expect(state.calls.some((c) => c.op === 'insert')).toBe(false)
  })

  it('maps the date trigger error to a friendly sale_date field error', async () => {
    state.errors['sales.insert'] = { message: 'sale date cannot be before the harvest date' }
    const res = await saveSale(null, form())
    expect(res).toMatchObject({ ok: false, fieldErrors: { sale_date: [expect.any(String)] } })
  })

  it('returns validation field errors', async () => {
    const res = await saveSale(null, form({ sale_rate: '' }))
    expect(res).toMatchObject({ ok: false, fieldErrors: { sale_rate: expect.any(Array) } })
  })
})

describe('deleteSale', () => {
  it('deletes the sale and its sale_form market row, then regenerates reports', async () => {
    const msg = await redirectOf(deleteSale(HID))
    expect(msg).toBe(`REDIRECT:/harvests/${HID}`)
    expect(state.calls.some((c) => c.table === 'sales' && c.op === 'delete')).toBe(true)
    const rate = state.calls.find((c) => c.table === 'market_rates' && c.op === 'delete')
    expect(rate?.eqs).toContainEqual(['source', 'sale_form'])
    expect(gen).toHaveBeenCalledWith(expect.anything(), { harvestId: HID })
  })
})
