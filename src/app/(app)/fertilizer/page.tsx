import { T } from '@/lib/i18n/client'
import { Loading } from '@/components/ui/loading'
import { Suspense } from 'react'
import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { todayIST } from '@/lib/domain/dates'
import { Card } from '@/components/ui/card'
import { ApplicationForm } from '@/components/fertilizer/ApplicationForm'
import { ConfirmDeleteButton } from '@/components/common/ConfirmDeleteButton'
import { deleteApplication } from './actions'
import { moneyYears, parseYear } from '@/lib/domain/money'
import { summarizeCost } from '@/lib/domain/fertilizer'
import { formatINR } from '@/lib/domain/format'
import { fetchAll } from '@/lib/supabase/paged'
import { EffectTable } from '@/components/fertilizer/EffectTable'

const rate = (n: number | null) => (n === null ? '—' : `${formatINR(n)}`)
const pill = (active: boolean) =>
  `shrink-0 rounded-full border px-3 py-1.5 text-sm ${active ? 'bg-primary text-primary-foreground' : 'bg-background'}`

const dash = (n: number | null, digits: number) => (n === null ? '—' : Number(n).toFixed(digits))

async function Applications() {
  const supabase = await createServerClient()
  const [{ data: rows, error }, { data: farms }] = await Promise.all([
    supabase
      .from('fertilizer_npk')
      .select('id, farm_id, date, fertilizer_name, quantity_kg, n_kg, p_kg, k_kg, unit, loads, cost, cost_per_nutrient_kg, n_per_tree_kg, p_per_tree_kg, k_per_tree_kg')
      .order('date', { ascending: false })
      .limit(50),
    supabase.from('farms').select('id, name'),
  ])
  if (error) return <p className="text-destructive">{error.message}</p>
  if (!rows?.length) return <p className="text-muted-foreground">No applications yet.</p>
  const farmName = new Map((farms ?? []).map((f) => [f.id, f.name]))
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.id}>
          <Card className="p-4">
            <div className="flex items-baseline justify-between">
              <span className="font-medium">
                {r.fertilizer_name} · {Number(r.quantity_kg)} kg
              </span>
              <span className="text-sm text-muted-foreground">{r.date}</span>
            </div>
            <div className="text-sm text-muted-foreground">{farmName.get(r.farm_id) ?? 'Farm'}</div>
            {(r.loads !== null || r.cost !== null) && (
              <div className="mt-1 text-sm">
                {r.loads !== null && (
                  <span>
                    {Number(r.loads)} <T>loads</T> ·{' '}
                  </span>
                )}
                {r.cost !== null ? (
                  <span>
                    {formatINR(Number(r.cost))}
                    {r.cost_per_nutrient_kg !== null && (
                      <span className="text-muted-foreground">
                        {' '}
                        · {formatINR(Number(r.cost_per_nutrient_kg))} <T>per kg nutrient</T>
                      </span>
                    )}
                  </span>
                ) : null}
              </div>
            )}
            <div className="mt-1 text-sm">
              N {Number(r.n_kg)} / P {Number(r.p_kg)} / K {Number(r.k_kg)} kg
            </div>
            <div className="text-sm text-muted-foreground">
              Per tree: N {dash(r.n_per_tree_kg, 4)} / P {dash(r.p_per_tree_kg, 4)} / K {dash(r.k_per_tree_kg, 4)} kg
            </div>
            <EffectTable applicationId={r.id} />
            <ConfirmDeleteButton id={r.id} action={deleteApplication} />
          </Card>
        </li>
      ))}
    </ul>
  )
}

async function CostSummary({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const sp = await searchParams
  const supabase = await createServerClient()
  const currentYear = Number(todayIST().slice(0, 4))
  const year = parseYear(sp.year, currentYear)
  const [all, inYear] = await Promise.all([
    fetchAll((a, b) => supabase.from('fertilizer_npk').select('id, date').order('date').order('id').range(a, b)),
    fetchAll((a, b) =>
      supabase
        .from('fertilizer_npk')
        .select('id, fertilizer_name, n_kg, p_kg, k_kg, cost')
        .gte('date', `${year}-01-01`)
        .lte('date', `${year}-12-31`)
        .order('id')
        .range(a, b),
    ),
  ])
  const err = all.error ?? inYear.error
  if (err) return <p className="text-destructive">{err.message}</p>
  const years = moneyYears((all.data ?? []).map((r) => String(r.date)), currentYear)
  if (!years.includes(year)) years.push(year)
  years.sort((a, b) => b - a)
  const rows = summarizeCost(
    (inYear.data ?? []).map((r) => ({
      fertilizer_name: r.fertilizer_name as string,
      n_kg: Number(r.n_kg),
      p_kg: Number(r.p_kg),
      k_kg: Number(r.k_kg),
      cost: r.cost === null ? null : Number(r.cost),
    })),
  )
  return (
    <Card className="gap-2 p-4">
      <h2 className="font-medium">
        <T>Cost per nutrient</T>
      </h2>
      <nav aria-label="Year" className="-mx-4 flex gap-2 overflow-x-auto px-4">
        {years.map((y) => (
          <Link key={y} href={`/fertilizer?year=${y}`} className={pill(y === year)}>
            {y}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          <T>No applications in this year.</T>
        </p>
      ) : (
        <ul className="divide-y text-sm">
          {rows.map((r) => (
            <li key={r.name} className="flex items-baseline justify-between gap-2 py-2">
              <span className="font-medium">{r.name}</span>
              <span className="text-right">
                {Number(r.nutrientKg.toFixed(1))} kg N+P+K · {r.cost > 0 ? formatINR(r.cost) : '—'} ·{' '}
                <strong>{r.costPerNutrientKg === null ? '—' : `${rate(r.costPerNutrientKg)}/kg`}</strong>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

async function FormLoader() {
  const supabase = await createServerClient()
  const [farms, ferts] = await Promise.all([
    supabase.from('farms').select('id, name').eq('active', true).order('name'),
    supabase.from('fertilizer_master').select('id, name, name_ta, unit, kg_per_load, n_pct, p_pct, k_pct').order('name'),
  ])
  if (farms.error) return <p className="text-destructive">{farms.error.message}</p>
  return <ApplicationForm farms={farms.data ?? []} fertilizers={(ferts.data ?? []).map((f) => ({
        id: f.id,
        name: f.name,
        name_ta: f.name_ta,
        unit: f.unit as 'kg' | 'load',
        kg_per_load: f.kg_per_load === null ? null : Number(f.kg_per_load),
        n_pct: Number(f.n_pct),
        p_pct: Number(f.p_pct),
        k_pct: Number(f.k_pct),
      }))} today={todayIST()} />
}

export default function Page({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">🌱 <T>Fertilizer</T></h1>
        <Link href="/fertilizer/master" className="text-sm underline">
          Manage fertilizers
        </Link>
      </div>
      <Suspense fallback={<Loading />}>
        <FormLoader />
      </Suspense>
      <Suspense fallback={<Loading />}>
        <CostSummary searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<Loading />}>
        <Applications />
      </Suspense>
    </div>
  )
}
