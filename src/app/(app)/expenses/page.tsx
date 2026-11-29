import { Suspense } from 'react'
import { createServerClient } from '@/lib/supabase/server'
import { todayIST } from '@/lib/domain/dates'
import { formatINR } from '@/lib/domain/format'
import { deleteExpense } from './actions'
import { Card } from '@/components/ui/card'
import { Loading } from '@/components/ui/loading'
import { ConfirmDeleteButton } from '@/components/common/ConfirmDeleteButton'
import { ExpenseForm } from '@/components/expenses/ExpenseForm'
import { T } from '@/lib/i18n/client'

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

async function FormLoader() {
  const supabase = await createServerClient()
  const [farms, used] = await Promise.all([
    supabase.from('farms').select('id, name, acreage').eq('active', true).order('name'),
    supabase.from('expenses').select('category').limit(1000),
  ])
  if (farms.error) return <p className="text-destructive">{farms.error.message}</p>
  const categories = [...new Set((used.data ?? []).map((r) => r.category as string))]
  return <ExpenseForm farms={(farms.data ?? []).map((f) => ({ ...f, acreage: Number(f.acreage ?? 0) }))} today={todayIST()} categories={categories} />
}

async function Summary() {
  const supabase = await createServerClient()
  const year = todayIST().slice(0, 4)
  const [exp, rev] = await Promise.all([
    supabase.from('expenses').select('category, amount').gte('date', `${year}-01-01`).lte('date', `${year}-12-31`).limit(5000),
    // Money can be summed across methods; quantities never are. Revenue = net of transport, by sale month.
    supabase
      .from('sales_monthly')
      .select('net')
      .gte('month', `${year}-01-01`)
      .lte('month', `${year}-12-31`)
      .limit(5000),
  ])
  const err = exp.error ?? rev.error
  if (err) return <p className="text-destructive">{err.message}</p>
  const byCat = new Map<string, number>()
  let total = 0
  for (const e of exp.data ?? []) {
    const a = Number(e.amount)
    total += a
    byCat.set(e.category, (byCat.get(e.category) ?? 0) + a)
  }
  const revenue = (rev.data ?? []).reduce((s, r) => s + Number(r.net ?? 0), 0)
  const profit = revenue - total
  return (
    <Card className="gap-2 p-4">
      <h2 className="font-medium">
        <T>Profit this year</T> ({year})
      </h2>
      <div className="flex justify-between text-sm">
        <span className="text-muted-foreground"><T>Revenue (sold, after transport)</T></span>
        <span>{formatINR(revenue)}</span>
      </div>
      <div className="flex justify-between text-sm">
        <span className="text-muted-foreground"><T>Total expenses</T></span>
        <span>{formatINR(total)}</span>
      </div>
      <div className="flex justify-between border-t pt-2 font-semibold">
        <span><T>Profit</T></span>
        <span className={profit < 0 ? 'text-destructive' : 'text-primary'}>{formatINR(profit)}</span>
      </div>
      {byCat.size > 0 && (
        <div className="space-y-1 border-t pt-2 text-sm">
          <div className="text-xs text-muted-foreground"><T>By category</T></div>
          {[...byCat].sort((a, b) => b[1] - a[1]).map(([c, v]) => (
            <div key={c} className="flex justify-between">
              <span><T>{cap(c)}</T></span>
              <span>{formatINR(v)}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

async function Recent() {
  const supabase = await createServerClient()
  const { data: rows, error } = await supabase
    .from('expenses')
    .select('id, date, category, amount, notes, expense_shares(farm_id, farms(name))')
    .order('date', { ascending: false })
    .limit(50)
  if (error) return <p className="text-destructive">{error.message}</p>
  if (!rows?.length) return <p className="text-muted-foreground"><T>No expenses recorded.</T></p>
  const { data: linked } = await supabase
    .from('fertilizer_applications')
    .select('expense_id')
    .in('expense_id', rows.map((r) => r.id))
  const fromFertilizer = new Set((linked ?? []).map((l) => l.expense_id as string))
  const farmNames = (r: (typeof rows)[number]) =>
    (r.expense_shares ?? []).map((s) => {
      const f = (Array.isArray(s.farms) ? s.farms[0] : s.farms) as { name: string } | null | undefined
      return f?.name
    }).filter((n): n is string => !!n).sort((a, b) => a.localeCompare(b))
  return (
    <section className="space-y-2">
      <h2 className="font-medium"><T>Recent expenses</T></h2>
      <ul className="space-y-3">
        {rows.map((r) => {
          const names = farmNames(r)
          return (
            <li key={r.id}>
              <Card className="p-4">
                <div className="flex items-baseline justify-between">
                  <span className="font-medium"><T>{cap(r.category)}</T></span>
                  <span className="font-semibold">{formatINR(Number(r.amount))}</span>
                </div>
                <div className="text-sm text-muted-foreground">
                  {names.length > 1 ? (
                    <>
                      <T>Shared:</T> {names.join(', ')}
                    </>
                  ) : (
                    (names[0] ?? <T>Farm</T>)
                  )}{' '}
                  · {r.date}
                </div>
                {r.notes ? <div className="text-sm">{r.notes}</div> : null}
                {fromFertilizer.has(r.id) ? (
                  <div className="mt-1 text-xs text-muted-foreground"><T>From fertilizer log</T></div>
                ) : (
                  <ConfirmDeleteButton id={r.id} action={deleteExpense} />
                )}
              </Card>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export default function Page() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">
        🧾 <T>Expenses</T>
      </h1>
      <Suspense fallback={<Loading />}>
        <Summary />
      </Suspense>
      <Suspense fallback={<Loading />}>
        <FormLoader />
      </Suspense>
      <Suspense fallback={<Loading />}>
        <Recent />
      </Suspense>
    </div>
  )
}
