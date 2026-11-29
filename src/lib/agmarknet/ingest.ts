import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchMandiPrices, type MandiRow } from './client'

type Admin = ReturnType<typeof createAdminClient>

export const COMMODITIES = ['Coconut', 'Copra', 'Coconut Seed', 'Tender Coconut'] as const
const CONFLICT = 'arrival_date,state,district,market,commodity,variety,grade'

export type AgmarknetResult = {
  skipped?: string
  fetched: number
  upserted: number
  invalid: number
  commodities: Record<string, number>
  errors: string[]
}

/** Same-day reruns update in place; duplicate keys inside one batch would make Postgres reject the upsert. */
function dedupe(rows: MandiRow[]): MandiRow[] {
  const map = new Map<string, MandiRow>()
  for (const r of rows) {
    map.set([r.arrival_date, r.state, r.district, r.market, r.commodity, r.variety, r.grade].join('\u0001'), r)
  }
  return [...map.values()]
}

/** Pulls Tamil Nadu mandi prices per commodity. One commodity failing does not stop the rest. */
export async function ingestAgmarknet(
  deps: { apiKey?: string; fetchImpl?: typeof fetch; admin?: Admin } = {},
): Promise<AgmarknetResult> {
  const result: AgmarknetResult = { fetched: 0, upserted: 0, invalid: 0, commodities: {}, errors: [] }
  const apiKey = deps.apiKey ?? process.env.AGMARKNET_API_KEY
  if (!apiKey) return { ...result, skipped: 'AGMARKNET_API_KEY not set' }
  const admin = deps.admin ?? createAdminClient()

  for (const commodity of COMMODITIES) {
    try {
      const { rows, skipped } = await fetchMandiPrices({ apiKey, commodity, fetchImpl: deps.fetchImpl })
      result.invalid += skipped
      result.fetched += rows.length
      result.commodities[commodity] = rows.length
      const unique = dedupe(rows)
      for (let i = 0; i < unique.length; i += 200) {
        const { error } = await admin.from('mandi_prices').upsert(unique.slice(i, i + 200), { onConflict: CONFLICT })
        if (error) throw new Error(error.message)
        result.upserted += Math.min(200, unique.length - i)
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      result.errors.push(`${commodity}: ${msg.split(apiKey).join('***')}`)
    }
  }
  return result
}
