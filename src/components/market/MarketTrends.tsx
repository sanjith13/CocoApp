import { T } from '@/lib/i18n/client'
import { Card } from '@/components/ui/card'
import { LineTrend } from '@/components/charts/LineTrend'
import { BarSeries } from '@/components/charts/BarSeries'
import { distinctMonthCount } from '@/lib/domain/market'
import { monthLabel, monthName, num } from '@/lib/domain/dashboard'
import { RATE_LABELS, type RateType } from '@/lib/validation/market'
import type { ChartRow } from '@/components/charts/shared'

export type RangeRow = { rate_type: string; month: string; min_rate: unknown; max_rate: unknown; avg_rate: unknown }
export type SeasonRow = { rate_type: string; cal_month: unknown; avg_rate: unknown }

const unitOf = (t: RateType) => RATE_LABELS[t].match(/\((.+)\)/)?.[1] ?? ''

export function MarketTrends({ range, seasonal }: { range: RangeRow[]; seasonal: SeasonRow[] }) {
  const types = (Object.keys(RATE_LABELS) as RateType[]).filter((t) => range.some((r) => r.rate_type === t))
  if (types.length === 0) return null
  return (
    <>
      {types.map((t) => {
        const rows = range.filter((r) => r.rate_type === t)
        const band: ChartRow[] = rows
          .map((r) => String(r.month).slice(0, 10))
          .sort()
          .slice(-24)
          .map((m) => {
            const r = rows.find((x) => String(x.month).slice(0, 10) === m)!
            return { x: monthLabel(m), min: num(r.min_rate), avg: num(r.avg_rate), max: num(r.max_rate) }
          })
        const unit = unitOf(t)
        const months = distinctMonthCount(rows)
        const season: ChartRow[] = seasonal
          .filter((s) => s.rate_type === t)
          .map((s) => ({ m: Number(s.cal_month), v: num(s.avg_rate) }))
          .sort((a, b) => a.m - b.m)
          .map((s) => ({ x: monthName(s.m), v: s.v }))
        return (
          <div key={t} className="space-y-4">
            <Card className="gap-2 p-4">
              <h3 className="font-medium">{RATE_LABELS[t]}</h3>
              <p className="text-xs text-muted-foreground">
                <T>Monthly low, average and high (last 24 months)</T>
              </p>
              <LineTrend
                data={band}
                xKey="x"
                series={[
                  { key: 'max', label: 'High', unit },
                  { key: 'avg', label: 'Average', unit },
                  { key: 'min', label: 'Low', unit },
                ]}
              />
            </Card>
            <Card className="gap-2 p-4">
              <h3 className="font-medium">{RATE_LABELS[t]}</h3>
              <p className="text-xs text-muted-foreground">
                <T>Average by calendar month across years</T>
                {months < 12 && (
                  <>
                    {' · '}
                    <T>needs 12+ months of data</T>
                  </>
                )}
              </p>
              <BarSeries data={season} xKey="x" series={[{ key: 'v', label: 'Average', unit }]} />
            </Card>
          </div>
        )
      })}
    </>
  )
}
