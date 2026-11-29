import { T } from '@/lib/i18n/client'
import { Card } from '@/components/ui/card'
import { formatINR, formatPct } from '@/lib/domain/format'
import { monthRangeLabel } from '@/lib/domain/market'
import type { SellData, SellLine } from '@/lib/market/sellOrHold'

const qty = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 })
const rateFmt = (n: number | null) => (n === null ? '—' : `₹${qty.format(n)}`)
const dayFmt = (iso: string | null) => {
  if (!iso) return '—'
  const d = new Date(`${iso}T00:00:00Z`)
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

function Line({ line }: { line: SellLine }) {
  const whole = line.type === 'whole_nut_per_nut'
  const k = line.kpi
  return (
    <div className="space-y-1 rounded-lg border p-3 text-sm">
      <div className="font-medium">
        <T>{whole ? 'Whole nut' : 'Dehusked'}</T>
        {line.lots > 0 ? (
          <span className="font-normal text-muted-foreground">
            {' · '}
            {line.lots} <T>lots</T> · {qty.format(line.quantity)} <T>{whole ? 'nuts' : 'tons'}</T>
          </span>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <span>
          <T>latest</T> {rateFmt(k.latest)} ({dayFmt(k.latest_date)})
        </span>
        <span>
          <T>30-day</T> {rateFmt(k.avg30)} {line.pct30 !== null && formatPct(line.pct30)}
        </span>
        <span>
          <T>year</T> {rateFmt(k.avgYear)} {line.pctYear !== null && formatPct(line.pctYear)}
        </span>
        <span>
          <T>high</T> {rateFmt(k.high)}
        </span>
        <span>
          <T>low</T> {rateFmt(k.low)}
        </span>
      </div>
      {line.lots > 0 && (
        <div>
          <T>Value now</T> {formatINR(line.value_now)} · <T>at year average</T> {formatINR(line.value_at_avg)}
        </div>
      )}
      {line.hint?.best && (
        <div className="text-muted-foreground">
          <T>Seasonal:</T> {monthRangeLabel(line.hint.best.from, line.hint.best.to)}{' '}
          <T>usually runs above the yearly average</T> +{line.hint.best.pct}%
        </div>
      )}
      {line.hint?.worst && (
        <div className="text-muted-foreground">
          <T>Seasonal:</T> {monthRangeLabel(line.hint.worst.from, line.hint.worst.to)}{' '}
          <T>usually runs below the yearly average</T> {line.hint.worst.pct}%
        </div>
      )}
    </div>
  )
}

export function SellOrHold({ data }: { data: SellData }) {
  return (
    <Card className="gap-3 p-4">
      <h2 className="font-medium">
        <T>Sell or hold</T>
      </h2>
      {data.unsoldLots === 0 ? (
        <p className="text-sm text-muted-foreground">
          <T>No unsold lots.</T>
        </p>
      ) : (
        <p className="text-sm">
          <T>Unsold:</T> {data.unsoldLots} <T>lots</T>
          {data.unsoldNuts > 0 && (
            <>
              {' · '}
              {qty.format(data.unsoldNuts)} <T>nuts</T>
            </>
          )}
          {data.unsoldTons > 0 && (
            <>
              {' · '}
              {qty.format(data.unsoldTons)} <T>tons</T>
            </>
          )}
          {data.farms.length > 0 && <span className="text-muted-foreground"> · {data.farms.join(', ')}</span>}
        </p>
      )}
      {data.lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          <T>No market rates yet. Add some below.</T>
        </p>
      ) : (
        data.lines.map((l) => <Line key={l.type} line={l} />)
      )}
    </Card>
  )
}

/** One-line summary for the dashboard. */
export function SellOrHoldSummary({ data }: { data: SellData }) {
  if (data.unsoldLots === 0) return <T>No unsold lots.</T>
  const l = data.lines.find((x) => x.value_now !== null) ?? data.lines[0]
  return (
    <>
      <T>Unsold:</T> {data.unsoldLots} <T>lots</T>
      {l && l.value_now !== null && (
        <>
          {' · '}
          <T>Value now</T> {formatINR(l.value_now)}
        </>
      )}
      {l && l.pctYear !== null && (
        <>
          {' · '}
          <T>latest rate vs year average</T> {formatPct(l.pctYear)}
        </>
      )}
    </>
  )
}
