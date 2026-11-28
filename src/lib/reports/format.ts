import { formatINR, formatPct } from '@/lib/domain/format'
import type { ReportSnapshot } from './snapshot'

type Harvest = ReportSnapshot['harvest']

/**
 * Label/value rows for the report's Harvest section. Reads only stored snapshot JSON; tolerates
 * old snapshots that have no `grades` or `sale` keys.
 */
export function harvestRows(h: Harvest, period?: { start: string; end: string }): { k: string; v: string }[] {
  const qty = `${h.quantity} ${h.unit}${h.nuts !== undefined ? ` (${h.nuts.toLocaleString('en-IN')} nuts)` : ''}`
  const rows: { k: string; v: string }[] = [
    { k: 'Date', v: h.date },
    { k: 'Quantity', v: qty },
  ]
  if (h.grades) {
    const g = h.grades
    rows.push({
      k: 'Grades',
      v: `Large ${g.largeMudi} mudi + ${g.largeLoose} loose, Small ${g.smallMudi} mudi + ${g.smallLoose} loose`,
    })
  }
  rows.push(
    { k: 'Previous', v: h.previous ? `${h.previous.quantity} ${h.previous.unit}` : '—' },
    { k: 'Change', v: formatPct(h.changePct) },
  )
  if (period) rows.push({ k: 'Period', v: `${period.start} to ${period.end}` })
  const s = h.sale
  if (s) {
    const unit = h.unit === 'mudi' ? 'nut' : 'ton'
    rows.push(
      { k: 'Sold on', v: s.date },
      { k: 'Buyer', v: s.buyer ?? '—' },
      { k: 'Market', v: s.market ?? '—' },
      { k: 'Sale rate', v: `${formatINR(s.rate)} / ${unit}` },
      { k: 'Gross revenue', v: formatINR(s.gross) },
      { k: 'Transport', v: formatINR(s.transport) },
      { k: 'Net revenue', v: formatINR(s.net) },
    )
    if (s.expectedAtSale !== null) rows.push({ k: 'Expected at sale', v: formatINR(s.expectedAtSale) })
  } else {
    rows.push({
      k: 'Revenue',
      v: h.revenue !== null ? formatINR(h.revenue) : h.estimatedRevenue !== null ? `est. ${formatINR(h.estimatedRevenue)}` : '—',
    })
  }
  return rows
}
