import { T } from '@/lib/i18n/client'
import { Loading } from '@/components/ui/loading'
import { Suspense } from 'react'
import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { todayIST } from '@/lib/domain/dates'
import { MarketRateForm } from '@/components/market/MarketRateForm'
import { ConfirmDeleteButton } from '@/components/common/ConfirmDeleteButton'
import { deleteMarketRate } from './actions'
import { RATE_LABELS, mergeMarketNames, type RateType } from '@/lib/validation/market'
import { moneyYears, parseYear } from '@/lib/domain/money'
import { loadKpis, loadSellOrHold, type KpiRow, type SellData } from '@/lib/market/sellOrHold'
import { SellOrHold } from '@/components/market/SellOrHold'
import { RateKpis } from '@/components/market/RateKpis'
import { MarketTrends } from '@/components/market/MarketTrends'
import { MandiCard } from '@/components/market/MandiCard'

type SP = { year?: string }

const pill = (active: boolean) =>
  `shrink-0 rounded-full border px-3 py-1.5 text-sm ${active ? 'bg-primary text-primary-foreground' : 'bg-background'}`

function RateTable({
  title,
  rows,
}: {
  title: string
  rows: Array<{ id?: string; market_name: string; rate_type: string; rate: number; date: string }>
}) {
  return (
    <section className="space-y-2">
      <h2 className="font-medium">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No rates yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left">
              <tr>
                <th className="p-2">Market</th>
                <th className="p-2">Type</th>
                <th className="p-2 text-right">Rate</th>
                <th className="p-2">Date</th>
                {rows.some((r) => r.id) && <th className="p-2"></th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id ?? `${r.market_name}-${r.rate_type}-${i}`} className="border-t">
                  <td className="p-2">{r.market_name}</td>
                  <td className="p-2">{RATE_LABELS[r.rate_type as RateType] ?? r.rate_type}</td>
                  <td className="p-2 text-right">{r.rate}</td>
                  <td className="p-2">{r.date}</td>
                  {rows.some((x) => x.id) && (
                    <td className="p-2">{r.id && <ConfirmDeleteButton id={r.id} action={deleteMarketRate} />}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

async function MarketContent({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams
  const supabase = await createServerClient()
  const currentYear = Number(todayIST().slice(0, 4))
  const year = parseYear(sp.year, currentYear)
  const isCurrent = year === currentYear
  const [latest, recent, range, seasonal, sell] = await Promise.all([
    supabase.from('latest_rates').select('market_name, rate_type, rate, date').order('market_name'),
    supabase
      .from('market_rates')
      .select('id, market_name, rate_type, rate, date')
      .order('date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(30),
    supabase
      .from('market_rate_monthly_range')
      .select('rate_type, month, min_rate, max_rate, avg_rate')
      .order('month'),
    supabase.from('market_rate_seasonal').select('rate_type, cal_month, avg_rate'),
    isCurrent
      ? loadSellOrHold(supabase, year, null)
      : loadKpis(supabase, year).then((k): { data?: SellData; kpis: KpiRow[]; error?: string } => k),
  ])
  const err = latest.error?.message ?? recent.error?.message ?? range.error?.message ?? seasonal.error?.message ?? sell.error
  if (err) return <p className="text-destructive">{err}</p>
  const years = moneyYears((range.data ?? []).map((r) => String(r.month)), currentYear)
  if (!years.includes(year)) years.push(year)
  years.sort((a, b) => b - a)
  const sellData = 'data' in sell ? sell.data : undefined
  const kpis: KpiRow[] = sellData?.kpis ?? ('kpis' in sell ? (sell.kpis as KpiRow[]) : [])
  const names = mergeMarketNames((recent.data ?? []).map((r) => r.market_name))
  return (
    <>
      <nav aria-label="Year" className="-mx-4 flex gap-2 overflow-x-auto px-4">
        {years.map((y) => (
          <Link key={y} href={`/market?year=${y}`} className={pill(y === year)}>
            {y}
          </Link>
        ))}
      </nav>
      {isCurrent && sellData && <SellOrHold data={sellData} />}
      <RateKpis rows={kpis} currentYear={isCurrent} year={year} />
      <MarketRateForm marketNames={names} today={todayIST()} />
      <RateTable title="Latest rates" rows={latest.data ?? []} />
      <RateTable title="Recent entries" rows={recent.data ?? []} />
      <MarketTrends range={range.data ?? []} seasonal={seasonal.data ?? []} />
      <MandiCard />
    </>
  )
}

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">💰 <T>Market rates</T></h1>
      <Suspense fallback={<Loading />}>
        <MarketContent searchParams={searchParams} />
      </Suspense>
    </div>
  )
}
