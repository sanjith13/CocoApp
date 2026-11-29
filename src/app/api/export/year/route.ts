import { z } from 'zod'
import { createServerClient } from '@/lib/supabase/server'
import { loadYearData } from '@/lib/export/load'
import { buildYearSheets } from '@/lib/export/sheets'
import { sheetsToXlsx } from '@/lib/export/xlsx'
import { download, slug, text, XLSX_TYPE } from '@/lib/export/http'

export const maxDuration = 60

const Query = z.object({
  year: z.coerce.number().int().min(1990).max(2100),
  farm: z.union([z.literal('all'), z.string().uuid()]),
  format: z.enum(['xlsx', 'pdf']),
})

export async function GET(request: Request) {
  const supabase = await createServerClient()
  const { data } = await supabase.auth.getUser()
  if (!data.user) return text(401, 'Unauthorized')

  const sp = new URL(request.url).searchParams
  const parsed = Query.safeParse({ year: sp.get('year'), farm: sp.get('farm') ?? 'all', format: sp.get('format') ?? 'xlsx' })
  if (!parsed.success) return text(400, 'Bad request')
  const { year, farm, format } = parsed.data
  if (format === 'pdf') return text(400, 'PDF coming soon')

  const d = await loadYearData(supabase, { year, farm })
  if (farm !== 'all' && d.farms.length === 0) return text(404, 'Farm not found')

  const buf = await sheetsToXlsx(buildYearSheets(d))
  const name = farm === 'all' ? 'all' : slug(d.farms[0]?.name)
  return download(new Uint8Array(buf), XLSX_TYPE, `cocoapp-${name}-${year}.xlsx`)
}
