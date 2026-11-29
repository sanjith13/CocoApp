const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export type SeasonalWindow = { from: number; to: number; pct: number }
export type SeasonalHint = { best?: SeasonalWindow; worst?: SeasonalWindow }

const THRESHOLD_PCT = 5

export function monthRangeLabel(from: number, to: number): string {
  return `${MONTHS[from - 1]}–${MONTHS[to - 1]}`
}

export function pctVs(current: number | null, ref: number | null): number | null {
  if (current == null || ref == null || ref === 0) return null
  return ((current - ref) / ref) * 100
}

const round1 = (n: number) => Math.round(n * 10) / 10

export function seasonalHint(
  rows: { cal_month: number; avg_rate: number; months: number }[],
  overallAvg: number,
  distinctMonths: number,
): SeasonalHint | null {
  if (distinctMonths < 12 || !(overallAvg > 0)) return null
  const dev = new Map<number, number>()
  for (const r of rows) dev.set(r.cal_month, (r.avg_rate - overallAvg) / overallAvg)

  let best: SeasonalWindow | undefined
  let worst: SeasonalWindow | undefined
  for (let start = 1; start <= 12; start++) {
    const mid = (start % 12) + 1
    const to = (mid % 12) + 1
    const d1 = dev.get(start)
    const d2 = dev.get(mid)
    const d3 = dev.get(to)
    if (d1 === undefined || d2 === undefined || d3 === undefined) continue
    const pct = round1(((d1 + d2 + d3) / 3) * 100)
    const w = { from: start, to, pct }
    if (!best || pct > best.pct) best = w
    if (!worst || pct < worst.pct) worst = w
  }

  const out: SeasonalHint = {}
  if (best && best.pct >= THRESHOLD_PCT) out.best = best
  if (worst && worst.pct <= -THRESHOLD_PCT) out.worst = worst
  return out
}

export type UnsoldLot = {
  method: 'mudi' | 'ton'
  quantity: number
  estimated_revenue: number | null
  farm_name: string
}

export function unsoldSummary(
  rows: UnsoldLot[],
  yearAvg: { whole_nut_per_nut: number | null; dehusked_per_ton: number | null },
) {
  let nuts = 0
  let tons = 0
  let valueNow: number | null = null
  let valueAtYearAvg: number | null = null
  for (const r of rows) {
    if (r.method === 'mudi') nuts += r.quantity
    else tons += r.quantity
    if (r.estimated_revenue != null) valueNow = (valueNow ?? 0) + r.estimated_revenue
    const avg = r.method === 'mudi' ? yearAvg.whole_nut_per_nut : yearAvg.dehusked_per_ton
    if (avg != null) valueAtYearAvg = (valueAtYearAvg ?? 0) + r.quantity * avg
  }
  return { lots: rows.length, nuts, tons, valueNow, valueAtYearAvg }
}

/** Number of distinct year-months in rows like { month: '2026-03-01' } (null-safe). */
export function distinctMonthCount(rows: { month: string | null }[]): number {
  return new Set(rows.map((r) => (r.month ? String(r.month).slice(0, 7) : null)).filter(Boolean)).size
}

export type SellRateType = 'whole_nut_per_nut' | 'dehusked_per_ton'

/** Rate types the sell-or-hold card shows: those matching unsold lots, else whole nut + dehusked where data exists. */
export function sellRateTypes(unsold: { method: 'mudi' | 'ton' }[], available: ReadonlySet<string>): SellRateType[] {
  const all: SellRateType[] = ['whole_nut_per_nut', 'dehusked_per_ton']
  const wanted: SellRateType[] = unsold.length
    ? all.filter((t) => unsold.some((u) => u.method === (t === 'whole_nut_per_nut' ? 'mudi' : 'ton')))
    : all
  return wanted.filter((t) => available.has(t))
}
