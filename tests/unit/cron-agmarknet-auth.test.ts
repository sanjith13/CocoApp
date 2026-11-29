import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const ingest = vi.hoisted(() =>
  vi.fn(async () => ({ fetched: 1, upserted: 1, invalid: 0, commodities: {}, errors: [] as string[] })),
)
vi.mock('@/lib/agmarknet/ingest', () => ({ ingestAgmarknet: ingest }))

import { GET } from '@/app/api/cron/agmarknet/route'

const req = (auth?: string) =>
  new Request('http://localhost/api/cron/agmarknet', { headers: auth ? { authorization: auth } : {} })

describe('cron agmarknet auth', () => {
  beforeEach(() => {
    ingest.mockClear()
    vi.stubEnv('CRON_SECRET', 's3cret')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('401 without bearer', async () => {
    expect((await GET(req())).status).toBe(401)
    expect(ingest).not.toHaveBeenCalled()
  })
  it('401 when CRON_SECRET unset', async () => {
    vi.stubEnv('CRON_SECRET', '')
    expect((await GET(req('Bearer undefined'))).status).toBe(401)
    expect(ingest).not.toHaveBeenCalled()
  })
  it('200 with the right bearer', async () => {
    const res = await GET(req('Bearer s3cret'))
    expect(res.status).toBe(200)
    expect(ingest).toHaveBeenCalledOnce()
  })
})
