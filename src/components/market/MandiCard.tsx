import { T } from '@/lib/i18n/client'
import { Card } from '@/components/ui/card'
import { LineTrend } from '@/components/charts/LineTrend'
import { createServerClient } from '@/lib/supabase/server'
import { fetchAll } from '@/lib/supabase/paged'
import { avgBy, dayLabel, num } from '@/lib/domain/dashboard'
import { todayIST } from '@/lib/domain/dates'
import type { ChartRow } from '@/components/charts/shared'

const qty = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })
const p = (n: number | null) => (n === null ? '—' : qty.format(n))

function daysAgoIso(today: string, n: number): string {
  const d = new Date(`${today}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - n)
  return d.toISOString().slice(0, 10)
}

export async function MandiCard() {
  // Server-only: just whether the key exists is checked; the key itself is never rendered.
  const keySet = !!process.env.AGMARKNET_API_KEY
  const supabase = await createServerClient()
  const since = daysAgoIso(todayIST(), 90)
  const [latest, trend] = await Promise.all([
    supabase
      .from('mandi_latest')
      .select('district, market, commodity, variety, min_price, max_price, modal_price, arrival_date')
      .order('commodity')
      .order('market'),
    fetchAll((a, b) =>
      supabase
        .from('mandi_prices')
        .select('id, commodity, arrival_date, modal_price')
        .gte('arrival_date', since)
        .order('arrival_date')
        .order('id')
        .range(a, b),
    ),
  ])
  const err = latest.error ?? trend.error
  const rows = latest.data ?? []
  return (
    <Card className="gap-3 p-4">
      <h2 className="font-medium">
        <T>Agmarknet mandi prices</T>
      </h2>
      <p className="text-xs text-muted-foreground">
        <T>Government mandi prices in ₹ per quintal. Shown for reference only; they do not affect your rates or revenue.</T>
      </p>
      {err ? (
        <p className="text-destructive">{err.message}</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {keySet ? (
            <T>No data yet. Prices appear after the next daily fetch.</T>
          ) : (
            <T>Agmarknet key not set — add it in Vercel settings</T>
          )}
        </p>
      ) : (
        <>
          <p className="text-sm">
            <span className="font-medium">
              <T>Markets found:</T>
            </span>{' '}
            {[...new Set(rows.map((r) => `${r.market} (${r.district})`))].join(', ')}
          </p>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left">
                <tr>
                  <th className="p-2"><T>Market</T></th>
                  <th className="p-2"><T>Commodity</T></th>
                  <th className="p-2 text-right"><T>Min</T></th>
                  <th className="p-2 text-right"><T>Max</T></th>
                  <th className="p-2 text-right"><T>Modal</T></th>
                  <th className="p-2"><T>Date</T></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.market}-${r.commodity}-${r.variety}-${i}`} className="border-t">
                    <td className="p-2">{r.market}</td>
                    <td className="p-2">
                      {r.commodity}
                      {r.variety ? ` (${r.variety})` : ''}
                    </td>
                    <td className="p-2 text-right">{p(num(r.min_price))}</td>
                    <td className="p-2 text-right">{p(num(r.max_price))}</td>
                    <td className="p-2 text-right">{p(num(r.modal_price))}</td>
                    <td className="p-2">{r.arrival_date}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {[...new Set(trend.data.map((r) => r.commodity as string))].sort().map((c) => {
            const pts = avgBy(
              trend.data.filter((r) => r.commodity === c),
              (r) => r.arrival_date as string,
              (r) => num(r.modal_price),
            )
            const data: ChartRow[] = pts.map(([d, v]) => ({ x: dayLabel(d), v: Math.round(v) }))
            return (
              <div key={c} className="space-y-1">
                <h3 className="text-sm font-medium">
                  {c}{' '}
                  <span className="font-normal text-muted-foreground">
                    (<T>modal price, last 90 days</T>)
                  </span>
                </h3>
                <LineTrend data={data} xKey="x" series={[{ key: 'v', label: 'Modal', unit: '₹/quintal' }]} />
              </div>
            )
          })}
        </>
      )}
    </Card>
  )
}
