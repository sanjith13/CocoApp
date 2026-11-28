import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { Card } from '@/components/ui/card'
import { KpiCard } from '@/components/kpi/KpiCard'
import { T } from '@/lib/i18n/client'
import { BarLineCombo } from '@/components/charts/BarLineCombo'
import { CategoryPie } from '@/components/charts/CategoryPie'
import { ChartEmpty, type ChartRow } from '@/components/charts/shared'
import { monthLabel, num } from '@/lib/domain/dashboard'
import { formatINR } from '@/lib/domain/format'
import { fetchAll } from '@/lib/supabase/paged'
import {
  moneyYears,
  perUnit,
  rankFarms,
  toCents,
  toQuarterly,
  topCategories,
  type FarmYearRow,
  type RankSort,
} from '@/lib/domain/money'

export type MoneyPeriod = 'monthly' | 'quarterly'
export type MoneyPatch = { year?: number; sort?: RankSort; period?: MoneyPeriod }

type Props = {
  farm: string | null
  year: number
  currentYear: number
  sort: RankSort
  period: MoneyPeriod
  /** Builds a dashboard href that keeps the current farm and money params, with the patch applied. */
  hrefFor: (patch: MoneyPatch) => string
}

const SORTS: [RankSort, string][] = [
  ['profit_acre', 'Profit/acre'],
  ['profit_tree', 'Profit/tree'],
  ['revenue_acre', 'Revenue/acre'],
  ['nuts_acre', 'Nuts/acre'],
]

const pill = (active: boolean) =>
  `shrink-0 rounded-full border px-3 py-1.5 text-sm ${active ? 'bg-primary text-primary-foreground' : 'bg-background'}`

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
const money = (n: number | null) => (n === null ? '—' : formatINR(n))
const profitCls = (n: number | null) => (n !== null && n < 0 ? 'text-destructive' : '')

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <Card className="gap-2 p-4">
      <h3 className="font-medium">
        <T>{title}</T>
      </h3>
      {note ? (
        <p className="text-xs text-muted-foreground">
          <T>{note}</T>
        </p>
      ) : null}
      {children}
    </Card>
  )
}

function ExpensesLink() {
  return (
    <Link href="/expenses" className="underline">
      <T>Add one on the Expenses page</T>
    </Link>
  )
}

function StatCard({ label, value, negative }: { label: string; value: string; negative: boolean }) {
  return (
    <Card className="gap-1 p-4">
      <div className="text-xs text-muted-foreground">
        <T>{label}</T>
      </div>
      <div className={`text-xl font-semibold leading-tight ${negative ? 'text-destructive' : ''}`}>{value}</div>
    </Card>
  )
}

export async function MoneyPanel({ farm, year, currentYear, sort, period, hrefFor }: Props) {
  const supabase = await createServerClient()
  const from = `${year}-01-01`
  const to = `${year}-12-31`
  const [yearRows, monthsAll, monthly, cats] = await Promise.all([
    supabase.rpc('farm_money_year', { p_year: year }),
    fetchAll((a, b) => supabase.from('farm_money_monthly').select('month').order('month').range(a, b)),
    fetchAll((a, b) =>
      supabase
        .from('farm_money_monthly')
        .select('farm_id, month, revenue, expenses, profit')
        .gte('month', from)
        .lte('month', to)
        .order('month')
        .order('farm_id')
        .range(a, b),
    ),
    fetchAll((a, b) =>
      supabase
        .from('expense_category_monthly')
        .select('farm_id, month, category, amount')
        .gte('month', from)
        .lte('month', to)
        .order('month')
        .order('farm_id')
        .order('category')
        .range(a, b),
    ),
  ])
  const err = yearRows.error ?? monthsAll.error ?? monthly.error ?? cats.error
  if (err) return <p className="text-destructive">{err.message}</p>

  const toYearRow = (r: Record<string, unknown>): FarmYearRow => ({
    farm_id: String(r.farm_id),
    farm_name: String(r.farm_name),
    acreage: Number(r.acreage ?? 0),
    trees: Number(r.trees ?? 0),
    revenue: Number(r.revenue ?? 0),
    expenses: Number(r.expenses ?? 0),
    profit: Number(r.profit ?? 0),
    nuts: Number(r.nuts ?? 0),
    tons: Number(r.tons ?? 0),
  })
  const allRows: FarmYearRow[] = ((yearRows.data ?? []) as Record<string, unknown>[]).map(toYearRow)
  const scoped = farm ? allRows.filter((r) => r.farm_id === farm) : allRows
  // "All" is active farms only, so monthly/category views drop inactive farms' rows to match the ranking.
  const activeIds = new Set(allRows.map((r) => r.farm_id))
  const inScope = (id: string) => (farm ? id === farm : activeIds.has(id))

  const sumC = (f: (r: FarmYearRow) => number) => scoped.reduce((s, r) => s + toCents(f(r)), 0) / 100
  const revenue = sumC((r) => r.revenue)
  const expenses = sumC((r) => r.expenses)
  const profit = sumC((r) => r.profit)
  const profitAcre = perUnit(profit, scoped.reduce((s, r) => s + r.acreage, 0))
  const profitTree = perUnit(profit, scoped.reduce((s, r) => s + r.trees, 0))

  const years = moneyYears(
    (monthsAll.data ?? []).map((r) => String(r.month)),
    currentYear,
  )
  if (!years.includes(year)) years.push(year)
  years.sort((a, b) => b - a)

  // Trend: sum farms per month in cents.
  const byMonth = new Map<string, { revenue: number; expenses: number; profit: number }>()
  for (const r of monthly.data ?? []) {
    if (!inScope(r.farm_id)) continue
    const k = String(r.month).slice(0, 7) + '-01'
    const cur = byMonth.get(k) ?? { revenue: 0, expenses: 0, profit: 0 }
    cur.revenue += toCents(num(r.revenue) ?? 0)
    cur.expenses += toCents(num(r.expenses) ?? 0)
    cur.profit += toCents(num(r.profit) ?? 0)
    byMonth.set(k, cur)
  }
  const monthRows = [...byMonth.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([month, v]) => ({ month, revenue: v.revenue / 100, expenses: v.expenses / 100, profit: v.profit / 100 }))
  const trend: ChartRow[] = (period === 'quarterly' ? toQuarterly(monthRows) : monthRows).map((r) => ({
    x: period === 'quarterly' ? r.month : monthLabel(r.month),
    revenue: r.revenue,
    expenses: r.expenses,
    profit: r.profit,
  }))

  // Category totals and category x farm table.
  const catFarm = new Map<string, Map<string, number>>()
  for (const r of cats.data ?? []) {
    if (!inScope(r.farm_id)) continue
    const row = catFarm.get(r.category) ?? new Map<string, number>()
    row.set(r.farm_id, (row.get(r.farm_id) ?? 0) + toCents(num(r.amount) ?? 0))
    catFarm.set(r.category, row)
  }
  const catTotals = [...catFarm.entries()].map(([category, m]) => ({
    category,
    amount: [...m.values()].reduce((s, c) => s + c, 0) / 100,
  }))
  const pieData = topCategories(catTotals, 6)
  const tableCats = [...catTotals].sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category))
  const tableFarms = scoped.filter((r) => [...catFarm.values()].some((m) => m.has(r.farm_id)))

  const ranked = farm ? [] : rankFarms(allRows, sort)
  const maxAbs = Math.max(0, ...ranked.map((r) => Math.abs(r.value ?? 0)))
  const sortUnit = sort === 'nuts_acre' ? ' nuts/acre' : sort === 'profit_tree' ? '/tree' : '/acre'
  const fmtVal = (n: number | null) =>
    n === null ? '—' : sort === 'nuts_acre' ? `${Math.round(n).toLocaleString('en-IN')}${sortUnit}` : `${formatINR(n)}${sortUnit}`

  const noExpenses = catTotals.length === 0

  return (
    <div className="space-y-4">
      <nav aria-label="Year" className="-mx-4 flex gap-2 overflow-x-auto px-4">
        {years.map((y) => (
          <Link key={y} href={hrefFor({ year: y })} className={pill(y === year)}>
            {y}
          </Link>
        ))}
      </nav>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <KpiCard label="Revenue" value={formatINR(revenue)} sub="Sold, after transport" />
        <KpiCard label="Expenses" value={formatINR(expenses)} />
        <StatCard label="Profit" value={formatINR(profit)} negative={profit < 0} />
        <StatCard label="Profit/acre" value={money(profitAcre)} negative={profitAcre !== null && profitAcre < 0} />
        <StatCard label="Profit/tree" value={money(profitTree)} negative={profitTree !== null && profitTree < 0} />
      </div>

      {!farm && (
        <Section title="Farm ranking" note="Every active farm, best first. Needs acreage or trees to compare.">
          <nav aria-label="Sort" className="-mx-4 flex gap-2 overflow-x-auto px-4">
            {SORTS.map(([s, label]) => (
              <Link key={s} href={hrefFor({ sort: s })} className={pill(sort === s)}>
                <T>{label}</T>
              </Link>
            ))}
          </nav>
          <ul className="space-y-2">
            {ranked.map((r) => (
              <li key={r.farm_id} className="space-y-1">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="font-medium">{r.farm_name}</span>
                  <span className={sort.startsWith('profit') ? profitCls(r.value) : ''}>{fmtVal(r.value)}</span>
                </div>
                <div className="h-2 rounded-full bg-muted">
                  <div
                    className={`h-2 rounded-full ${r.value !== null && r.value < 0 ? 'bg-destructive' : 'bg-primary'}`}
                    style={{
                      width: `${maxAbs > 0 && r.value !== null ? Math.max(2, (Math.abs(r.value) / maxAbs) * 100) : 0}%`,
                    }}
                  />
                </div>
                <div className="text-xs text-muted-foreground">
                  {formatINR(r.revenue)} <T>revenue</T> · {formatINR(r.expenses)} <T>expenses</T> ·{' '}
                  <span className={profitCls(r.profit)}>{formatINR(r.profit)}</span> <T>profit</T>
                  {r.tons > 0 && r.acreage > 0 && (
                    <>
                      {' '}
                      · {(r.tons / r.acreage).toFixed(2)} <T>tons/acre</T>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Where money goes" note="Expenses by category for the year (top 6, rest as Other).">
        {noExpenses ? (
          <p className="text-sm text-muted-foreground">
            <T>No expenses for this year.</T> <ExpensesLink />
          </p>
        ) : (
          <>
            <CategoryPie data={pieData} />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="py-1 pr-3 font-normal">
                      <T>Category</T>
                    </th>
                    {tableFarms.map((f) => (
                      <th key={f.farm_id} className="px-2 py-1 text-right font-normal">
                        {f.farm_name}
                      </th>
                    ))}
                    <th className="py-1 pl-2 text-right font-normal">
                      <T>Total</T>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {tableCats.map((c) => (
                    <tr key={c.category} className="border-b last:border-0">
                      <td className="py-1 pr-3">
                        <T>{cap(c.category)}</T>
                      </td>
                      {tableFarms.map((f) => {
                        const cents = catFarm.get(c.category)?.get(f.farm_id)
                        return (
                          <td key={f.farm_id} className="px-2 py-1 text-right">
                            {cents === undefined ? '—' : formatINR(cents / 100)}
                          </td>
                        )
                      })}
                      <td className="py-1 pl-2 text-right font-medium">{formatINR(c.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Section>

      <Section title="Revenue vs expenses" note="Bars: revenue and expenses. Line: profit.">
        <nav aria-label="Period" className="flex gap-2">
          <Link href={hrefFor({ period: 'monthly' })} className={pill(period === 'monthly')}>
            <T>Monthly</T>
          </Link>
          <Link href={hrefFor({ period: 'quarterly' })} className={pill(period === 'quarterly')}>
            <T>Quarterly</T>
          </Link>
        </nav>
        {trend.length === 0 ? (
          <div>
            <ChartEmpty message={<T>No sales or expenses for this year.</T>} />
            <p className="mt-2 text-sm">
              <ExpensesLink />
            </p>
          </div>
        ) : (
          <BarLineCombo
            data={trend}
            xKey="x"
            bars={[
              { key: 'revenue', label: 'Revenue', unit: '₹' },
              { key: 'expenses', label: 'Expenses', unit: '₹' },
            ]}
            lines={[{ key: 'profit', label: 'Profit', unit: '₹' }]}
          />
        )}
      </Section>
    </div>
  )
}
