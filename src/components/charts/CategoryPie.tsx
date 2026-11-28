'use client'

import { Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { useT } from '@/lib/i18n/client'
import { formatINR } from '@/lib/domain/format'
import { ChartShell } from './ChartShell'
import { ChartEmpty, colorAt, tooltipStyle } from './shared'

type Slice = { category: string; amount: number }

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
const PIE_COLORS = 6

/** Expense split by category. Slices arrive already reduced to top N + "other". */
export function CategoryPie({ data }: { data: Slice[] }) {
  const t = useT()
  const slices = data.filter((d) => d.amount > 0).map((d) => ({ name: t(cap(d.category)), value: d.amount }))
  if (slices.length === 0) return <ChartEmpty message={t('No expenses for this year.')} />
  return (
    <div className="h-64 w-full" role="img" aria-label={slices.map((s) => `${s.name} ${formatINR(s.value)}`).join(', ')}>
      <ChartShell>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={slices} dataKey="value" nameKey="name" innerRadius={45} outerRadius={85} paddingAngle={1}>
              {slices.map((s, i) => (
                <Cell key={s.name} fill={colorAt(i % PIE_COLORS)} stroke="var(--background)" />
              ))}
            </Pie>
            <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => formatINR(Number(v))} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
          </PieChart>
        </ResponsiveContainer>
      </ChartShell>
    </div>
  )
}
