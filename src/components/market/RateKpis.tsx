import { T } from '@/lib/i18n/client'
import { RATE_LABELS, type RateType } from '@/lib/validation/market'
import type { KpiRow } from '@/lib/market/sellOrHold'

const qty = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 })
const f = (n: number | null) => (n === null ? '—' : qty.format(n))

export function RateKpis({ rows, currentYear, year }: { rows: KpiRow[]; currentYear: boolean; year: number }) {
  if (rows.length === 0) return null
  return (
    <section className="space-y-2">
      <h2 className="font-medium">
        <T>Rate summary</T> ({year})
      </h2>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left">
            <tr>
              <th className="p-2"><T>Type</T></th>
              {currentYear && (
                <>
                  <th className="p-2 text-right"><T>Latest</T></th>
                  <th className="p-2 text-right"><T>7-day avg</T></th>
                  <th className="p-2 text-right"><T>30-day avg</T></th>
                </>
              )}
              <th className="p-2 text-right"><T>Year avg</T></th>
              <th className="p-2 text-right"><T>High</T></th>
              <th className="p-2 text-right"><T>Low</T></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.rate_type} className="border-t">
                <td className="p-2">{RATE_LABELS[r.rate_type as RateType] ?? r.rate_type}</td>
                {currentYear && (
                  <>
                    <td className="p-2 text-right">{f(r.latest)}</td>
                    <td className="p-2 text-right">{f(r.avg7)}</td>
                    <td className="p-2 text-right">{f(r.avg30)}</td>
                  </>
                )}
                <td className="p-2 text-right">{f(r.avgYear)}</td>
                <td className="p-2 text-right">{f(r.high)}</td>
                <td className="p-2 text-right">{f(r.low)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
