import { describe, it, expect, vi, beforeEach } from 'vitest'

const gen = vi.hoisted(() => vi.fn())
const redirectMock = vi.hoisted(() =>
  vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`)
  }),
)
const state = vi.hoisted(() => ({
  before: null as { farm_id: string; harvest_date: string } | null,
  calls: [] as { table: string; op: string; arg?: unknown }[],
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
      const rec = (name: string) => (arg?: unknown) => {
        op = name
        state.calls.push({ table, op: name, arg })
        return q
      }
      Object.assign(q, {
        select: () => q,
        eq: () => q,
        update: rec('update'),
        delete: rec('delete'),
        insert: rec('insert'),
        single: async () => ({ data: { id: 'new-id' }, error: state.errors[`${table}.${op}`] ?? null }),
        maybeSingle: async () => ({ data: table === 'harvests' ? state.before : null, error: null }),
        then: (f: (v: unknown) => unknown) => f({ data: null, error: state.errors[`${table}.${op}`] ?? null }),
      })
      return q
    },
  }),
}))

import { saveHarvest } from '@/app/(app)/harvests/actions'

const HID = '11111111-1111-4111-8111-111111111111'
function form(over: Record<string, string>) {
  const f = new FormData()
  const base = { id: HID, farm_id: 'farm-new', harvest_date: '2026-02-10', method: 'mudi', large_mudi: '10', ...over }
  for (const [k, v] of Object.entries(base)) f.set(k, v)
  return f
}
const run = async (over: Record<string, string>) => {
  try {
    await saveHarvest(null, form(over))
  } catch (e) {
    return (e as Error).message
  }
}

beforeEach(() => {
  gen.mockReset()
  gen.mockResolvedValue(undefined)
  redirectMock.mockClear()
  state.calls = []
  state.errors = {}
})

describe('saveHarvest sale handling', () => {
  const sold = { sold_today: 'on', sale_date: '2026-02-10', sale_rate: '15', transport_cost: '500' }
  const calls = (table: string, op: string) => state.calls.filter((c) => c.table === table && c.op === op)

  it('insert with sold_today inserts the sale with the rate, never writing it to market_rates', async () => {
    state.before = null
    await run({ id: '', ...sold })
    const sale = calls('sales', 'insert')
    expect(sale).toHaveLength(1)
    expect(sale[0].arg).toMatchObject({ rate: 15, harvest_id: 'new-id', transport_cost: 500 })
    expect(calls('market_rates', 'insert').some((c) => (c.arg as { rate: number }).rate === 15)).toBe(false)
  })

  it('insert without sold_today inserts no sale', async () => {
    state.before = null
    await run({ id: '' })
    expect(calls('sales', 'insert')).toHaveLength(0)
  })

  it('edit never creates or deletes a sale, with sold_today set or unset', async () => {
    state.before = { farm_id: 'farm-new', harvest_date: '2026-02-10' }
    await run({})
    await run(sold)
    expect(calls('sales', 'delete')).toHaveLength(0)
    expect(calls('sales', 'insert')).toHaveLength(0)
  })

  it('keeps the harvest and warns when the sale insert fails on a new harvest', async () => {
    state.before = null
    state.errors['sales.insert'] = { message: 'boom' }
    const msg = await run({ id: '', ...sold })
    expect(msg).toContain('REDIRECT:/harvests/new-id?notice=')
    expect(decodeURIComponent(msg!)).toContain('sale was not saved')
  })

  it('maps the trigger error on editing the harvest date to a friendly field error', async () => {
    state.before = { farm_id: 'farm-new', harvest_date: '2026-02-10' }
    state.errors['harvests.update'] = { message: 'harvest date cannot be after the sale date' }
    const res = await saveHarvest(null, form({}))
    expect(res).toMatchObject({ ok: false, fieldErrors: { harvest_date: [expect.stringContaining('after the sale date')] } })
  })
})

describe('saveHarvest report regeneration', () => {
  it('regenerates the old farm around the old date when the farm changes', async () => {
    state.before = { farm_id: 'farm-old', harvest_date: '2026-01-05' }
    await run({})
    expect(gen).toHaveBeenCalledTimes(2)
    expect(gen).toHaveBeenNthCalledWith(1, expect.anything(), { harvestId: HID, extraAfterDates: [] })
    expect(gen).toHaveBeenNthCalledWith(2, expect.anything(), { farmId: 'farm-old', extraAfterDates: ['2026-01-05'] })
  })

  it('same farm, moved date: one call with the old date', async () => {
    state.before = { farm_id: 'farm-new', harvest_date: '2026-01-05' }
    await run({})
    expect(gen).toHaveBeenCalledTimes(1)
    expect(gen).toHaveBeenCalledWith(expect.anything(), { harvestId: HID, extraAfterDates: ['2026-01-05'] })
  })

  it('redirects to the harvest with a retry notice when generation fails', async () => {
    state.before = { farm_id: 'farm-new', harvest_date: '2026-02-10' }
    gen.mockRejectedValue(new Error('boom'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const msg = await run({})
    expect(msg).toContain(`REDIRECT:/harvests/${HID}?notice=`)
    expect(decodeURIComponent(msg!)).toContain('the report could not be generated')
  })
})
