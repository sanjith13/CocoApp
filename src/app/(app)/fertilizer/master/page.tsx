import { T } from '@/lib/i18n/client'
import { Loading } from '@/components/ui/loading'
import { Suspense } from 'react'
import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { getAdminUser } from '@/lib/auth/admin'
import { Card } from '@/components/ui/card'
import { FertilizerForm } from '@/components/fertilizer/FertilizerForm'
import { BuiltinEditForm } from '@/components/fertilizer/BuiltinEditForm'

async function MasterList() {
  const supabase = await createServerClient()
  const [{ data, error }, admin] = await Promise.all([
    supabase
      .from('fertilizer_master')
      .select('id, user_id, name, name_ta, unit, kg_per_load, n_pct, p_pct, k_pct')
      .order('name'),
    getAdminUser(),
  ])
  if (error) return <p className="text-destructive">{error.message}</p>
  return (
    <ul className="space-y-2">
      {(data ?? []).map((f) => (
        <li key={f.id}>
          <Card className="flex flex-wrap items-baseline justify-between gap-x-3 p-3">
            <span className="font-medium">
              {f.name}
              {f.name_ta ? <span className="block text-sm font-normal text-muted-foreground">{f.name_ta}</span> : null}
            </span>
            <span className="text-sm text-muted-foreground">
              N {Number(f.n_pct)} / P {Number(f.p_pct)} / K {Number(f.k_pct)}
              {f.unit === 'load' ? (
                <>
                  {' '}
                  · <T>load</T> = {Number(f.kg_per_load)} kg
                </>
              ) : (
                <>
                  {' '}
                  · <T>kg</T>
                </>
              )}
              {f.user_id === null ? (
                <>
                  {' '}
                  (<T>built-in</T>)
                </>
              ) : null}
            </span>
            {admin && f.user_id === null ? (
              <BuiltinEditForm
                id={f.id}
                name_ta={f.name_ta ?? ''}
                n_pct={Number(f.n_pct)}
                p_pct={Number(f.p_pct)}
                k_pct={Number(f.k_pct)}
                kg_per_load={f.kg_per_load === null ? null : Number(f.kg_per_load)}
              />
            ) : null}
          </Card>
        </li>
      ))}
    </ul>
  )
}

export default function Page() {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">🌱 <T>Fertilizers</T></h1>
        <Link href="/fertilizer" className="text-sm underline">
          <T>Applications</T>
        </Link>
      </div>
      <Suspense fallback={<Loading />}>
        <MasterList />
      </Suspense>
      <h2 className="text-lg font-medium"><T>Add your own</T></h2>
      <FertilizerForm />
    </div>
  )
}
