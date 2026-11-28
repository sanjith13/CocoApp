export type Grades = { largeMudi: number; largeLoose: number; smallMudi: number; smallLoose: number }

/**
 * Billable nuts: large mudi = 200 nuts, small mudi = 100, small loose nuts count half (rounded down).
 * Matches the SQL generated column.
 */
export function billableNuts(g: Grades): number {
  return Math.round(g.largeMudi * 200) + g.largeLoose + Math.round(g.smallMudi * 100) + Math.floor(g.smallLoose / 2)
}

/** Live form preview of a sale; qty = billable nuts (mudi) or tons (ton). Rate is per nut or per ton. */
export function previewSale(
  method: 'mudi' | 'ton',
  qty: number,
  rate: number | null,
  transport: number,
): { gross: number; net: number } | null {
  void method // unit follows method but the arithmetic is identical
  if (rate === null) return null
  const gross = qty * rate
  return { gross, net: gross - transport }
}
