import { T } from '@/lib/i18n/client'
import { Loading } from '@/components/ui/loading'
import { Suspense } from 'react'
import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { Card } from '@/components/ui/card'
import { formatINR, formatPct } from '@/lib/domain/format'

async function HarvestList({ unsold }: { unsold: boolean }) {
  const supabase = await createServerClient()
  let query = supabase
    .from('harvest_stats')
    .select('id, farm_id, harvest_date, method, quantity, unit, sale_id, net_revenue, estimated_revenue, change_pct')
  if (unsold) query = query.is('sale_id', null)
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

async function Filtered({ searchParams }: { searchParams: Promise<{ unsold?: string | string[] }> }) {
  const { unsold } = await searchParams
  const on = (Array.isArray(unsold) ? unsold[0] : unsold) === '1'
  return (
    <>
      <Link href={on ? '/harvests' : '/harvests?unsold=1'} className="inline-block text-sm underline">
        {on ? <T>Show all</T> : <T>Unsold only</T>}
      </Link>
      <HarvestList unsold={on} />
    </>
  )
}

export default function Page({ searchParams }: { searchParams: Promise<{ unsold?: string | string[] }> }) {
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
