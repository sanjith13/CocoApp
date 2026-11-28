// Pure helpers for splitting shared expenses and shaping money-dashboard data.

export const toCents = (n: number) => Math.round(n * 100)
const round2 = (n: number) => Math.round(n * 100) / 100

export type SplitFarm = { id: string; name: string; acreage: number }

// share_i = round(total * acreage_i / sum(acreage), 2); the rounding remainder goes to the
// largest-acreage farm (ties: first by name). Zero total acreage => equal split, remainder to
// the first farm by name. Output keeps input order and always sums exactly to total.
export function splitByAcreage(total: number, farms: SplitFarm[]): { farm_id: string; amount: number }[] {
  if (farms.length === 0) return []
  const totalCents = toCents(total)
  const sumAcreage = farms.reduce((s, f) => s + f.acreage, 0)
  const weights = sumAcreage > 0 ? farms.map((f) => f.acreage) : farms.map(() => 1)
  const weightSum = sumAcreage > 0 ? sumAcreage : farms.length

  const cents = weights.map((w) => Math.round((totalCents * w) / weightSum))
  const remainder = totalCents - cents.reduce((s, c) => s + c, 0)

  let target = 0
  for (let i = 1; i < farms.length; i++) {
    if (weights[i] > weights[target] || (weights[i] === weights[target] && farms[i].name < farms[target].name)) target = i
  }
  if (remainder >= 0 || cents[target] + remainder >= 0) {
    cents[target] += remainder
  } else {
    // Rounding overshot the total by more than the target holds: take the excess cents one at a
    // time from the largest shares (ties by name) so no share goes below 0.
    for (let left = -remainder; left > 0; left--) {
      let big = -1
      for (let i = 0; i < farms.length; i++) {
        if (cents[i] <= 0) continue
        if (big === -1 || cents[i] > cents[big] || (cents[i] === cents[big] && farms[i].name < farms[big].name)) big = i
      }
      cents[big]--
    }
  }

  return farms.map((f, i) => ({ farm_id: f.id, amount: cents[i] / 100 }))
}

export function topCategories(rows: { category: string; amount: number }[], n = 6): { category: string; amount: number }[] {
  const sorted = [...rows].sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category))
  const top = sorted.slice(0, n).map((r) => ({ ...r }))
  const restSum = sorted.slice(n).reduce((s, r) => s + toCents(r.amount), 0)
  if (sorted.length <= n) return top
  const existing = top.find((r) => r.category === 'other')
  if (existing) existing.amount = round2(existing.amount + restSum / 100)
  else top.push({ category: 'other', amount: restSum / 100 })
  return top
}

type MonthRow = { month: string; revenue: number; expenses: number; profit: number }

// Months look like 'YYYY-MM' (or 'YYYY-MM-DD'); output keys are 'YYYY-Qn', ascending.
export function toQuarterly(rows: MonthRow[]): MonthRow[] {
  const acc = new Map<string, { revenue: number; expenses: number; profit: number }>()
  for (const r of rows) {
    const q = Math.floor((Number(r.month.slice(5, 7)) - 1) / 3) + 1
    const key = `${r.month.slice(0, 4)}-Q${q}`
    const cur = acc.get(key) ?? { revenue: 0, expenses: 0, profit: 0 }
    cur.revenue += toCents(r.revenue)
    cur.expenses += toCents(r.expenses)
    cur.profit += toCents(r.profit)
    acc.set(key, cur)
  }
  return [...acc.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([month, v]) => ({ month, revenue: v.revenue / 100, expenses: v.expenses / 100, profit: v.profit / 100 }))
}

export function perUnit(value: number, denom: number | null): number | null {
  if (denom === null || denom === 0 || !Number.isFinite(denom)) return null
  return value / denom
}

// Mirrors the farm_money_year RPC columns (numeric values as numbers).
export type FarmYearRow = {
  farm_id: string
  farm_name: string
  acreage: number
  trees: number
  revenue: number
  expenses: number
  profit: number
  nuts: number
  tons: number
}

export type RankSort = 'profit_acre' | 'profit_tree' | 'revenue_acre' | 'nuts_acre'

export type RankedRow = FarmYearRow & {
  profit_acre: number | null
  profit_tree: number | null
  revenue_acre: number | null
  nuts_acre: number | null
  value: number | null
}

export function rankFarms(rows: FarmYearRow[], sort: RankSort): RankedRow[] {
  const ranked = rows.map((r) => {
    const profit_acre = perUnit(r.profit, r.acreage)
    const profit_tree = perUnit(r.profit, r.trees)
    const revenue_acre = perUnit(r.revenue, r.acreage)
    const nuts_acre = perUnit(r.nuts, r.acreage)
    const byKey = { profit_acre, profit_tree, revenue_acre, nuts_acre }
    return { ...r, ...byKey, value: byKey[sort] }
  })
  return ranked.sort((a, b) => {
    if (a.value === null && b.value !== null) return 1
    if (b.value === null && a.value !== null) return -1
    if (a.value !== null && b.value !== null && a.value !== b.value) return b.value - a.value
    return a.farm_name.localeCompare(b.farm_name)
  })
}

/** Distinct years from 'YYYY-MM-DD' month strings plus the current year, newest first. */
export function moneyYears(months: string[], currentYear: number): number[] {
  const ys = new Set<number>([currentYear])
  for (const m of months) {
    const y = Number(m.slice(0, 4))
    if (Number.isInteger(y)) ys.add(y)
  }
  return [...ys].sort((a, b) => b - a)
}

/** A 4-digit year in 1990..2100, else the current year. */
export function parseYear(v: string | undefined, currentYear: number): number {
  if (v && /^\d{4}$/.test(v)) {
    const y = Number(v)
    if (y >= 1990 && y <= 2100) return y
  }
  return currentYear
}
