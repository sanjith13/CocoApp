import { T } from '@/lib/i18n/client'
import { Loading } from '@/components/ui/loading'
import { Suspense } from 'react'
import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { Card } from '@/components/ui/card'
import { formatINR, formatPct } from '@/lib/domain/format'
import { HarvestDownloads } from '@/components/export/HarvestDownloads'
import { parseYear } from '@/lib/domain/money'
import { todayIST } from '@/lib/domain/dates'

type SP = { unsold?: string | string[]; year?: string | string[]; farm?: string | string[] }
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function HarvestList({ unsold, year, farm }: { unsold: boolean; year: number | null; farm: string | null }) {
  const supabase = await createServerClient()
  let query = supabase
    .from('harvest_stats')
    .select('id, farm_id, harvest_date, method, quantity, unit, sale_id, net_revenue, estimated_revenue, change_pct')
  if (unsold) query = query.is('sale_id', null)
  if (year) query = query.gte('harvest_date', `${year}-01-01`).lte('harvest_date', `${year}-12-31`)
  if (farm) query = query.eq('farm_id', farm)
  const [{ data: rows, error }, { data: farms }] = await Promise.all([
    query.order('harvest_date', { ascending: false }).limit(100),
    supabase.from('farms').select('id, name'),
  ])
  if (error) return <p className="text-destructive">{error.message}</p>
  if (!rows?.length) return <p className="text-muted-foreground">{unsold ? <T>No unsold harvests.</T> : 'No harvests yet. Log your first one.'}</p>

  const farmName = new Map((farms ?? []).map((f) => [f.id, f.name]))
  return (
    <ul className="space-y-3">
      {rows.map((r) => {
        const qty = r.unit === 'nuts' ? `${Number(r.quantity).toLocaleString('en-IN')} nuts` : `${Number(r.quantity)} ton`
        const est = r.estimated_revenue
        return (
          <li key={r.id}>
            <Link href={`/harvests/${r.id}`}>
              <Card className="p-4">
                <div className="flex items-baseline justify-between">
                  <span className="font-medium">{farmName.get(r.farm_id) ?? 'Farm'}</span>
                  <span className="text-sm text-muted-foreground">{r.harvest_date}</span>
                </div>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="text-lg font-semibold">{qty}</span>
                  <span className="text-sm">{formatPct(r.change_pct)}</span>
                </div>
                <div className="mt-1 flex items-center justify-between text-sm text-muted-foreground">
                  <span>
                    {r.sale_id ? (
                      formatINR(r.net_revenue)
                    ) : est !== null ? (
                      `~${formatINR(est)}`
                    ) : (
                      <T>No rate yet</T>
                    )}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${r.sale_id ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}
                  >
                    {r.sale_id ? <T>Sold</T> : <T>Unsold</T>}
                  </span>
                </div>
              </Card>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

async function Filtered({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams
  const on = first(sp.unsold) === '1'
  const currentYear = Number(todayIST().slice(0, 4))
  const year = parseYear(first(sp.year), currentYear)
  const supabase = await createServerClient()
  const { data: farms } = await supabase.from('farms').select('id, name').order('name')
  const rawFarm = first(sp.farm)
  const farm = rawFarm && UUID.test(rawFarm) && (farms ?? []).some((f) => f.id === rawFarm) ? rawFarm : null
  // The list is only narrowed when the user explicitly picked a year or farm.
  const filterYear = first(sp.year) ? year : null
  const toggle = new URLSearchParams()
  if (first(sp.year)) toggle.set('year', String(year))
  if (farm) toggle.set('farm', farm)
  if (!on) toggle.set('unsold', '1')
  const toggleHref = toggle.size ? `/harvests?${toggle}` : '/harvests'
  const years = Array.from({ length: 6 }, (_, i) => currentYear - i)
  if (!years.includes(year)) years.push(year)
  return (
    <>
      <HarvestDownloads year={year} years={years} farm={farm} farms={farms ?? []} unsold={on} />
      <Link href={toggleHref} className="inline-block text-sm underline">
        {on ? <T>Show all</T> : <T>Unsold only</T>}
      </Link>
      <HarvestList unsold={on} year={filterYear} farm={farm} />
    </>
  )
}

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">🧺 <T>Harvests</T></h1>
        <Link href="/harvests/new" className="inline-flex h-11 items-center rounded-lg bg-primary px-4 text-primary-foreground">
          Add harvest
        </Link>
      </div>
      <Suspense fallback={<Loading />}>
        <Filtered searchParams={searchParams} />
      </Suspense>
    </div>
  )
}
