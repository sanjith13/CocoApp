import { describe, it, expect, vi, beforeEach } from 'vitest'
import ExcelJS from 'exceljs'

const getUser = vi.hoisted(() => vi.fn())
const maybeSingle = vi.hoisted(() => vi.fn())
const loadYearData = vi.hoisted(() => vi.fn())
const loadHarvests = vi.hoisted(() => vi.fn())

vi.mock('@/lib/supabase/server', () => ({
  createServerClient: async () => ({
    auth: { getUser },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }),
  }),
}))
vi.mock('@/lib/export/load', () => ({ loadYearData, loadHarvests }))

import { GET as yearGET } from '@/app/api/export/year/route'
import { GET as harvestGET } from '@/app/api/export/harvests/route'

const FARM = '11111111-1111-4111-8111-111111111111'
const req = (path: string) => new Request(`http://x${path}`)
const yearData = (farms: unknown[]) => ({
  year: 2026, meta: { farmLabel: 'Test Farm', generatedAt: '2026-11-29 10:00' }, farms,
  harvests: [], sales: [], expenses: [], shares: [], money: [], weather: [], fertilizer: [],
  npk: [], pests: [], rates: [], mandi: [], rateAvg: {},
})

beforeEach(() => {
  getUser.mockReset(); maybeSingle.mockReset(); loadYearData.mockReset(); loadHarvests.mockReset()
  getUser.mockResolvedValue({ data: { user: { id: 'u' } } })
})

describe('year route', () => {
  it('401 without session', async () => {
    getUser.mockResolvedValue({ data: { user: null } })
    expect((await yearGET(req('/api/export/year?year=2026&farm=all&format=xlsx'))).status).toBe(401)
  })
  it('400 on bad params', async () => {
    for (const q of ['year=1900&farm=all&format=xlsx', 'year=2026&farm=nope&format=xlsx', 'year=2026&farm=all&format=doc', 'year=abc&farm=all&format=xlsx'])
      expect((await yearGET(req(`/api/export/year?${q}`))).status).toBe(400)
  })
  it('returns a pdf with filename', async () => {
    loadYearData.mockResolvedValue(yearData([{ id: FARM, name: 'Amma Thottam', acreage: '2.5', trees: 40, active: true }]))
    const res = await yearGET(req(`/api/export/year?year=2026&farm=${FARM}&format=pdf`))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="cocoapp-amma-thottam-2026.pdf"')
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 4).toString()).toBe('%PDF')
  })
  it('404 for a farm the user cannot see', async () => {
    loadYearData.mockResolvedValue(yearData([]))
    expect((await yearGET(req(`/api/export/year?year=2026&farm=${FARM}&format=xlsx`))).status).toBe(404)
  })
  it('returns a workbook with sheets, headers and filename', async () => {
    loadYearData.mockResolvedValue(yearData([{ id: FARM, name: 'Amma Thottam', acreage: '2.5', trees: 40, active: true }]))
    const res = await yearGET(req(`/api/export/year?year=2026&farm=${FARM}&format=xlsx`))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="cocoapp-amma-thottam-2026.xlsx"')
    expect(res.headers.get('cache-control')).toBe('no-store')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await res.arrayBuffer())
    const names = wb.worksheets.map((w) => w.name)
    expect(names).toEqual(expect.arrayContaining(['Summary', 'Harvests', 'Sales']))
  })
  it('all farms filename', async () => {
    loadYearData.mockResolvedValue(yearData([]))
    const res = await yearGET(req('/api/export/year?year=2026&farm=all&format=xlsx'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-disposition')).toContain('cocoapp-all-2026.xlsx')
  })
})

const row = { farm: 'Amma Thottam', harvest_date: '2026-03-01', method: 'mudi', coconut_count: 1500, sale_id: null, estimated_revenue: '12345.5', notes: '=cmd' }

describe('harvests route', () => {
  it('401 without session', async () => {
    getUser.mockResolvedValue({ data: { user: null } })
    expect((await harvestGET(req('/api/export/harvests?format=csv'))).status).toBe(401)
  })
  it('400 on bad params', async () => {
    for (const q of ['from=2026-13-01', 'from=2026-05-01&to=2026-01-01', `farm=bad`, 'format=pdf'])
      expect((await harvestGET(req(`/api/export/harvests?${q}`))).status).toBe(400)
  })
  it('404 for unknown farm, loader not called', async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null })
    expect((await harvestGET(req(`/api/export/harvests?farm=${FARM}&format=csv`))).status).toBe(404)
    expect(loadHarvests).not.toHaveBeenCalled()
  })
  it('csv starts with BOM, guards injection, filename', async () => {
    maybeSingle.mockResolvedValue({ data: { id: FARM, name: 'Amma Thottam' }, error: null })
    loadHarvests.mockResolvedValue([row])
    const res = await harvestGET(req(`/api/export/harvests?farm=${FARM}&from=2026-01-01&to=2026-06-30&unsold=1&format=csv`))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="cocoapp-harvests-amma-thottam-2026-01-01_2026-06-30.csv"')
    expect(loadHarvests).toHaveBeenCalledWith(expect.anything(), { from: '2026-01-01', to: '2026-06-30', farm: FARM, unsold: true })
    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder().decode(bytes)
    expect(body).toContain("'=cmd")
  })
  it('xlsx has numeric cells and date cells', async () => {
    loadHarvests.mockResolvedValue([row])
    const res = await harvestGET(req('/api/export/harvests?from=2026-01-01&to=2026-12-31&format=xlsx'))
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="cocoapp-harvests-all-2026-01-01_2026-12-31.xlsx"')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await res.arrayBuffer())
    const ws = wb.getWorksheet('Harvests')!
    const hdr = (ws.getRow(1).values as unknown[]).slice(1) as string[]
    const r2 = ws.getRow(2)
    expect(r2.getCell(hdr.indexOf('Billable nuts') + 1).value).toBe(1500)
    expect(typeof r2.getCell(hdr.indexOf('Expected now (₹, unsold only)') + 1).value).toBe('number')
    expect(r2.getCell(hdr.indexOf('Harvest date') + 1).value).toBeInstanceOf(Date)
    expect(ws.getRow(1).font?.bold).toBe(true)
    expect(ws.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 })
  })
})

describe('non-Latin farm name filename', () => {
  it('uses farm-<id prefix>', async () => {
    loadYearData.mockResolvedValue(yearData([{ id: FARM, name: 'தோட்டம்', acreage: '2.5', trees: 40, active: true }]))
    const res = await yearGET(req(`/api/export/year?year=2026&farm=${FARM}&format=xlsx`))
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="cocoapp-farm-11111111-2026.xlsx"')
  })
})
