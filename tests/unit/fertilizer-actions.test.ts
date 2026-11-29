import { describe, it, expect, vi, beforeEach } from 'vitest'

const rpc = vi.hoisted(() => vi.fn())
const reval = vi.hoisted(() => vi.fn())
const insert = vi.hoisted(() => vi.fn())
const getAdminUser = vi.hoisted(() => vi.fn())
const adminUpdate = vi.hoisted(() => vi.fn())
const adminIs = vi.hoisted(() => vi.fn())
const adminSelect = vi.hoisted(() => vi.fn())
const adminFrom = vi.hoisted(() => vi.fn())
const farmUpdate = vi.hoisted(() => vi.fn())

vi.mock('next/cache', () => ({ revalidatePath: reval }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('next/server', () => ({ after: vi.fn() }))
vi.mock('@/lib/weather/ingest', () => ({ backfillFarmWeather: vi.fn() }))
vi.mock('@/lib/auth/admin', () => ({ getAdminUser }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: adminFrom }) }))
vi.mock('@/lib/supabase/server', () => ({
  createServerClient: async () => ({
    rpc,
    from: (t: string) =>
      t === 'farms'
        ? {
            select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { latitude: 1, longitude: 2 } }) }) }),
            update: (p: unknown) => {
              farmUpdate(p)
              return { eq: async () => ({ error: null }) }
            },
          }
        : { insert },
  }),
}))

import { saveApplication, saveFertilizer, updateBuiltinFertilizer } from '@/app/(app)/fertilizer/actions'
import { updateFarm } from '@/app/(app)/farms/actions'

function form(entries: [string, string][]) {
  const f = new FormData()
  for (const [k, v] of entries) f.append(k, v)
  return f
}
const loadForm: [string, string][] = [
  ['farm_id', 'f1'], ['date', '2026-03-01'], ['fertilizer_id', 'm1'], ['unit', 'load'],
  ['loads', '2'], ['price_per_load', '1500.5'], ['quantity_kg', ''], ['cost', ''], ['notes', ''],
]
const kgForm: [string, string][] = [
  ['farm_id', 'f1'], ['date', '2026-03-01'], ['fertilizer_id', 'm2'], ['unit', 'kg'],
  ['quantity_kg', '50'], ['cost', '300'], ['loads', ''], ['price_per_load', ''], ['notes', 'hi'],
]

beforeEach(() => {
  for (const m of [rpc, reval, insert, getAdminUser, adminUpdate, adminIs, adminSelect, adminFrom, farmUpdate]) m.mockReset()
  rpc.mockResolvedValue({ data: 'id', error: null })
  insert.mockResolvedValue({ error: null })
  adminSelect.mockResolvedValue({ data: [{ id: 'm1' }], error: null })
  adminIs.mockReturnValue({ select: adminSelect })
  adminUpdate.mockReturnValue({ eq: () => ({ is: adminIs }) })
  adminFrom.mockReturnValue({ update: adminUpdate })
})

describe('saveApplication', () => {
  it('calls the RPC with load args and revalidates three paths', async () => {
    expect(await saveApplication(null, form(loadForm))).toEqual({ ok: true })
    expect(rpc).toHaveBeenCalledWith('save_fertilizer_application', {
      p_farm: 'f1', p_date: '2026-03-01', p_fertilizer: 'm1', p_quantity_kg: null,
      p_loads: 2, p_price_per_load: 1500.5, p_cost: null, p_notes: null,
    })
    for (const p of ['/fertilizer', '/expenses', '/dashboard']) expect(reval).toHaveBeenCalledWith(p)
  })

  it('passes kg args', async () => {
    await saveApplication(null, form(kgForm))
    expect(rpc).toHaveBeenCalledWith('save_fertilizer_application', {
      p_farm: 'f1', p_date: '2026-03-01', p_fertilizer: 'm2', p_quantity_kg: 50,
      p_loads: null, p_price_per_load: null, p_cost: 300, p_notes: 'hi',
    })
  })

  it('does not call the RPC on validation failure', async () => {
    const res = await saveApplication(null, form(loadForm.map(([k, v]) => (k === 'loads' ? [k, ''] : [k, v]))))
    expect(res.ok).toBe(false)
    expect(rpc).not.toHaveBeenCalled()
  })

  it.each([
    ['farm not found', 'farm_id'],
    ['fertilizer not found', 'fertilizer_id'],
    ['enter loads and price per load', 'loads'],
    ['enter quantity in kg', 'quantity_kg'],
  ])('maps "%s" to field %s', async (message, field) => {
    rpc.mockResolvedValue({ data: null, error: { message } })
    const res = await saveApplication(null, form(loadForm))
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.fieldErrors?.[field]?.length).toBe(1)
    expect(reval).not.toHaveBeenCalled()
  })

  it('returns a generic error for unknown failures', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'boom internal' } })
    const res = await saveApplication(null, form(loadForm))
    expect(res).toEqual({ ok: false, error: 'Could not save the application.' })
  })
})

describe('saveFertilizer', () => {
  it('inserts unit, kg_per_load and name_ta', async () => {
    const res = await saveFertilizer(
      null,
      form([['name', 'X'], ['name_ta', 'TA'], ['n_pct', '1'], ['p_pct', '1'], ['k_pct', '1'], ['unit', 'load'], ['kg_per_load', '1500']]),
    )
    expect(res).toEqual({ ok: true })
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ unit: 'load', kg_per_load: 1500, name_ta: 'TA' }))
  })
})

describe('updateBuiltinFertilizer', () => {
  const mk = () =>
    form([['id', '11111111-1111-4111-8111-111111111111'], ['name_ta', 'TA'], ['n_pct', '2'], ['p_pct', '1'], ['k_pct', '1'], ['kg_per_load', '1800']])

  it('rejects non-admins without touching the admin client', async () => {
    getAdminUser.mockResolvedValue(null)
    expect(await updateBuiltinFertilizer(null, mk())).toEqual({ ok: false, error: 'Not allowed' })
    expect(adminFrom).not.toHaveBeenCalled()
  })

  it('lets admins update only name_ta, NPK and kg_per_load of built-in rows', async () => {
    getAdminUser.mockResolvedValue({ id: 'a' })
    expect(await updateBuiltinFertilizer(null, mk())).toEqual({ ok: true })
    expect(adminFrom).toHaveBeenCalledWith('fertilizer_master')
    expect(adminUpdate).toHaveBeenCalledWith({ name_ta: 'TA', n_pct: 2, p_pct: 1, k_pct: 1, kg_per_load: 1800 })
    expect(adminIs).toHaveBeenCalledWith('user_id', null)
  })

  it('validates input', async () => {
    getAdminUser.mockResolvedValue({ id: 'a' })
    const res = await updateBuiltinFertilizer(null, form([['id', 'bad'], ['n_pct', '200']]))
    expect(res.ok).toBe(false)
    expect(adminFrom).not.toHaveBeenCalled()
  })

  it('reports a missing built-in row', async () => {
    getAdminUser.mockResolvedValue({ id: 'a' })
    adminSelect.mockResolvedValue({ data: [], error: null })
    const res = await updateBuiltinFertilizer(null, mk())
    expect(res.ok).toBe(false)
  })
})

describe('updateFarm NPK targets', () => {
  const base: [string, string][] = [['name', 'A'], ['latitude', '1'], ['longitude', '2'], ['acreage', '3']]

  it('omits npk_target_* when the keys are absent', async () => {
    await updateFarm('fid', null, form(base))
    const payload = farmUpdate.mock.calls[0][0]
    expect(payload).not.toHaveProperty('npk_target_n_g')
    expect(payload).not.toHaveProperty('npk_target_p_g')
    expect(payload).not.toHaveProperty('npk_target_k_g')
  })

  it('writes values and null for blank when keys are present', async () => {
    await updateFarm('fid', null, form([...base, ['npk_target_n_g', '600'], ['npk_target_p_g', ''], ['npk_target_k_g', '1300']]))
    expect(farmUpdate.mock.calls[0][0]).toMatchObject({ npk_target_n_g: 600, npk_target_p_g: null, npk_target_k_g: 1300 })
  })
})
