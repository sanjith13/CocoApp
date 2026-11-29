export type MandiRow = {
  arrival_date: string
  state: string
  district: string
  market: string
  commodity: string
  variety: string
  grade: string
  min_price: number | null
  max_price: number | null
  modal_price: number | null
}

export const RESOURCE_ID = '9ef84268-d588-465a-a308-a864a43d0070'
const BASE = `https://api.data.gov.in/resource/${RESOURCE_ID}`
const STATE = 'Tamil Nadu'
const PAGE_LIMIT = 500
const ROW_CAP = 2000
const TIMEOUT_MS = 20_000

/** Case-insensitive field lookup that also ignores `_x0020_` / underscores / spaces. */
function pick(rec: Record<string, unknown>, name: string): unknown {
  const norm = (s: string) => s.toLowerCase().replace(/_x0020_/g, '').replace(/[\s_]/g, '')
  const want = norm(name)
  for (const k of Object.keys(rec)) if (norm(k) === want) return rec[k]
  return undefined
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')

function price(v: unknown): number | null | undefined {
  // undefined = invalid (non-numeric text); null = absent
  if (v === undefined || v === null) return null
  const s = text(v)
  if (s === '') return null
  if (!/^\d+(\.\d+)?$/.test(s)) return undefined
  return Number(s)
}

function isoDate(v: unknown): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text(v))
  if (!m) return null
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const dt = new Date(Date.UTC(y, mo - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** Parses a data.gov.in response. Bad rows are skipped and counted, never thrown. */
export function parseRecords(json: unknown): { rows: MandiRow[]; skipped: number } {
  const records = (json as { records?: unknown } | null)?.records
  if (!Array.isArray(records)) return { rows: [], skipped: 0 }
  const rows: MandiRow[] = []
  let skipped = 0
  for (const r of records) {
    if (!r || typeof r !== 'object') {
      skipped++
      continue
    }
    const rec = r as Record<string, unknown>
    const date = isoDate(pick(rec, 'arrival_date'))
    const state = text(pick(rec, 'state'))
    const market = text(pick(rec, 'market'))
    const commodity = text(pick(rec, 'commodity'))
    if (state.toLowerCase() !== STATE.toLowerCase()) {
      skipped++
      continue
    }
    const min = price(pick(rec, 'min_price'))
    const max = price(pick(rec, 'max_price'))
    const modal = price(pick(rec, 'modal_price'))
    if (!date || !state || !market || !commodity || min === undefined || max === undefined || modal === undefined) {
      skipped++
      continue
    }
    if (min === null && max === null && modal === null) {
      skipped++
      continue
    }
    rows.push({
      arrival_date: date,
      state,
      district: text(pick(rec, 'district')),
      market,
      commodity,
      variety: text(pick(rec, 'variety')),
      grade: text(pick(rec, 'grade')),
      min_price: min,
      max_price: max,
      modal_price: modal,
    })
  }
  return { rows, skipped }
}

function scrub(msg: string, apiKey: string): string {
  let out = msg
  for (const k of [apiKey, encodeURIComponent(apiKey)]) if (k) out = out.split(k).join('***')
  return out
}

async function getJson(url: string, apiKey: string, fetchImpl: typeof fetch): Promise<unknown> {
  let lastErr = 'unknown error'
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response
    try {
      res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    } catch (e) {
      lastErr = `Agmarknet request failed: ${e instanceof Error ? e.name : 'error'}`
      continue
    }
    if (!res.ok) {
      lastErr = `Agmarknet request failed (${res.status})`
      // Client errors (except 429) will not fix themselves: fail fast.
      if (res.status >= 400 && res.status < 500 && res.status !== 429) break
      continue
    }
    try {
      return await res.json()
    } catch (e) {
      lastErr = `Agmarknet request failed: ${e instanceof Error ? e.name : 'error'}`
    }
  }
  throw new Error(scrub(lastErr, apiKey))
}

/** Fetches all Tamil Nadu rows for one commodity, paging until a short page or the safety cap. */
export async function fetchMandiPrices(opts: {
  apiKey: string
  commodity: string
  fetchImpl?: typeof fetch
}): Promise<{ rows: MandiRow[]; skipped: number }> {
  const fetchImpl = opts.fetchImpl ?? fetch
  const rows: MandiRow[] = []
  let skipped = 0
  for (let offset = 0; offset < ROW_CAP; offset += PAGE_LIMIT) {
    const url =
      `${BASE}?api-key=${encodeURIComponent(opts.apiKey)}&format=json&limit=${PAGE_LIMIT}&offset=${offset}` +
      `&${encodeURIComponent('filters[state]')}=${encodeURIComponent(STATE)}` +
      `&${encodeURIComponent('filters[commodity]')}=${encodeURIComponent(opts.commodity)}`
    const body = await getJson(url, opts.apiKey, fetchImpl)
    const recs = (body as { records?: unknown } | null)?.records
    if (!Array.isArray(recs)) throw new Error('Agmarknet: unexpected response')
    const count = recs.length
    const parsed = parseRecords(body)
    rows.push(...parsed.rows)
    skipped += parsed.skipped
    if (count < PAGE_LIMIT) break
  }
  return { rows, skipped }
}
