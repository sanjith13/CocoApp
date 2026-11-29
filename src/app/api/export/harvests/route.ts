import { z } from 'zod'
import { createServerClient } from '@/lib/supabase/server'
import { loadHarvests } from '@/lib/export/load'
import { harvestSheet } from '@/lib/export/sheets'
import { sheetsToXlsx } from '@/lib/export/xlsx'
import { toCsv } from '@/lib/export/csv'
import { download, farmFileSlug, text, XLSX_TYPE } from '@/lib/export/http'
import { todayIST } from '@/lib/domain/dates'

export const maxDuration = 60

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s))
const Query = z.object({
  from: isoDate,
  to: isoDate,
  farm: z.union([z.literal('all'), z.string().uuid()]),
  unsold: z.boolean(),
  format: z.enum(['csv', 'xlsx']),
})

export async function GET(request: Request) {
  const supabase = await createServerClient()
  const { data } = await supabase.auth.getUser()
  if (!data.user) return text(401, 'Unauthorized')

  const sp = new URL(request.url).searchParams
  const yr = todayIST().slice(0, 4)
  const parsed = Query.safeParse({
    from: sp.get('from') ?? `${yr}-01-01`,
    to: sp.get('to') ?? `${yr}-12-31`,
    farm: sp.get('farm') ?? 'all',
    unsold: sp.get('unsold') === '1',
    format: sp.get('format') ?? 'csv',
  })
  if (!parsed.success || parsed.data.from > parsed.data.to) return text(400, 'Bad request')
  const { from, to, farm, unsold, format } = parsed.data

  let farmSlug = 'all'
  if (farm !== 'all') {
    const { data: f } = await supabase.from('farms').select('id, name').eq('id', farm).maybeSingle()
    if (!f) return text(404, 'Farm not found')
    farmSlug = farmFileSlug(f as { id: string; name: string })
  }

  const sheet = harvestSheet(await loadHarvests(supabase, { from, to, farm, unsold }))
  const base = `cocoapp-harvests-${farmSlug}-${from}_${to}`
  if (format === 'csv') return download(toCsv(sheet), 'text/csv; charset=utf-8', `${base}.csv`)
  return download(new Uint8Array(await sheetsToXlsx([sheet])), XLSX_TYPE, `${base}.xlsx`)
}
