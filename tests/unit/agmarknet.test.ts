import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fixture from '../fixtures/agmarknet-page.json'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))

import { parseRecords, fetchMandiPrices } from '@/lib/agmarknet/client'
import { ingestAgmarknet } from '@/lib/agmarknet/ingest'

const KEY = 'sup3r-secret-key'
const page = (n: number, offset = 0) => ({
  records: Array.from({ length: n }, (_, i) => ({
    state: 'Tamil Nadu', district: 'D', market: `M${offset + i}`, commodity: 'Coconut', variety: 'Other', grade: 'FAQ',
    arrival_date: '28/11/2026', min_price: '1', max_price: '3', modal_price: '2',
  })),
})
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })

describe('parseRecords', () => {
  it('parses fixture, tolerates case variants, skips bad rows', () => {
    const { rows, skipped } = parseRecords(fixture)
    expect(rows).toHaveLength(3)
    expect(skipped).toBe(4)
    expect(rows[0]).toEqual({
      arrival_date: '2026-11-28', state: 'Tamil Nadu', district: 'Coimbatore', market: 'Pollachi',
      commodity: 'Coconut', variety: 'Other', grade: 'FAQ', min_price: 2500, max_price: 3100, modal_price: 2800,
    })
    expect(rows[1].market).toBe('Erode')
    expect(rows[1].modal_price).toBe(2750.25)
    expect(rows[2].variety).toBe('')
  })
  it('handles non-object input', () => {
    expect(parseRecords(null)).toEqual({ rows: [], skipped: 0 })
    expect(parseRecords({ records: 'x' })).toEqual({ rows: [], skipped: 0 })
  })
})

describe('fetchMandiPrices', () => {
  it('stops when a page is shorter than the limit', async () => {
    const f = vi.fn().mockResolvedValueOnce(ok(page(500))).mockResolvedValueOnce(ok(page(20, 500)))
    const r = await fetchMandiPrices({ apiKey: KEY, commodity: 'Coconut', fetchImpl: f as never })
    expect(r.rows).toHaveLength(520)
    expect(f).toHaveBeenCalledTimes(2)
    const url = String(f.mock.calls[0][0])
    expect(url).toContain('filters%5Bstate%5D=Tamil%20Nadu')
    expect(url).toContain('filters%5Bcommodity%5D=Coconut')
    expect(url).toContain('offset=0')
    expect(String(f.mock.calls[1][0])).toContain('offset=500')
  })
  it('stops at the 2000-row cap', async () => {
    const f = vi.fn(async () => ok(page(500)))
    const r = await fetchMandiPrices({ apiKey: KEY, commodity: 'Coconut', fetchImpl: f as never })
    expect(f).toHaveBeenCalledTimes(4)
    expect(r.rows).toHaveLength(2000)
  })
  it('retries once then throws without leaking the key', async () => {
    const f = vi.fn(async (u: string) => {
      throw new Error(`network down for ${u}`)
    })
    const err = await fetchMandiPrices({ apiKey: KEY, commodity: 'Coconut', fetchImpl: f as never }).catch((e) => e)
    expect(f).toHaveBeenCalledTimes(2)
    expect(err).toBeInstanceOf(Error)
    expect(err.message).not.toContain(KEY)
  })
  it('drops non-Tamil Nadu rows case-insensitively and counts them invalid', () => {
    const mk = (state: string) => ({ ...page(1).records[0], state })
    const r = parseRecords({ records: [mk(' tamil nadu '), mk('Kerala'), mk('TAMIL NADU')] })
    expect(r.rows).toHaveLength(2)
    expect(r.skipped).toBe(1)
  })
  it('throws on a response without a records array, without echoing the body', async () => {
    const f = vi.fn(async () => ok({ message: 'SECRET-BODY' }))
    const err = await fetchMandiPrices({ apiKey: KEY, commodity: 'Coconut', fetchImpl: f as never }).catch((e) => e)
    expect(err.message).toBe('Agmarknet: unexpected response')
  })
  it('fails fast on 4xx except 429', async () => {
    const f = vi.fn(async () => new Response('no', { status: 403 }))
    await fetchMandiPrices({ apiKey: KEY, commodity: 'Coconut', fetchImpl: f as never }).catch(() => {})
    expect(f).toHaveBeenCalledTimes(1)
    const g = vi.fn(async () => new Response('slow', { status: 429 }))
    await fetchMandiPrices({ apiKey: KEY, commodity: 'Coconut', fetchImpl: g as never }).catch(() => {})
    expect(g).toHaveBeenCalledTimes(2)
  })
  it('HTTP errors are reported without the key', async () => {
    const f = vi.fn(async () => new Response('bad', { status: 403 }))
    const err = await fetchMandiPrices({ apiKey: KEY, commodity: 'Coconut', fetchImpl: f as never }).catch((e) => e)
    expect(err.message).toContain('403')
    expect(err.message).not.toContain(KEY)
  })
})

describe('ingestAgmarknet', () => {
  beforeEach(() => vi.stubEnv('AGMARKNET_API_KEY', ''))
  afterEach(() => vi.unstubAllEnvs())

  it('skips without a key and never fetches', async () => {
    const f = vi.fn()
    const r = await ingestAgmarknet({ fetchImpl: f as never })
    expect(r.skipped).toBe('AGMARKNET_API_KEY not set')
    expect(f).not.toHaveBeenCalled()
  })

  it('upserts with onConflict on the unique columns, isolates commodity errors', async () => {
    const calls: Array<{ table: string; rows: Array<Record<string, unknown>>; opts: unknown }> = []
    const admin = {
      from: (table: string) => ({
        upsert: async (rows: Array<Record<string, unknown>>, opts: unknown) => {
          calls.push({ table, rows, opts })
          return { error: null }
        },
      }),
    }
    const f = vi.fn(async (u: string) => {
      if (u.includes('Copra')) throw new Error(`boom ${u}`)
      if (u.includes('Coconut%20Seed') || u.includes('Tender')) return ok({ records: [] })
      return ok(fixture)
    })
    const r = await ingestAgmarknet({ apiKey: KEY, fetchImpl: f as never, admin: admin as never })
    expect(calls).toHaveLength(1)
    expect(calls[0].table).toBe('mandi_prices')
    expect(calls[0].opts).toEqual({ onConflict: 'arrival_date,state,district,market,commodity,variety,grade' })
    expect(r.fetched).toBe(3)
    expect(r.upserted).toBe(3)
    expect(r.invalid).toBe(4)
    expect(r.commodities.Coconut).toBe(3)
    expect(r.commodities['Coconut Seed']).toBe(0)
    expect(r.errors).toHaveLength(1)
    expect(r.errors[0]).not.toContain(KEY)
  })
})
