import { T } from '@/lib/i18n/client'
import { Loading } from '@/components/ui/loading'
import { Suspense } from 'react'
import Link from 'next/link'
import { HarvestFormLoader } from '@/components/harvests/HarvestFormLoader'
import { DeleteHarvestButton } from '@/components/harvests/DeleteHarvestButton'
import { createServerClient } from '@/lib/supabase/server'
import { todayIST } from '@/lib/domain/dates'
import { formatINR } from '@/lib/domain/format'
import { Card } from '@/components/ui/card'
import { SaleCard } from '@/components/harvests/SaleCard'
import { SaleForm } from '@/components/harvests/SaleForm'
import { DeleteSaleButton } from '@/components/harvests/DeleteSaleButton'
import { loadSuggestions } from '@/components/harvests/loadSuggestions'

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<{ notice?: string | string[] }>
}

async function SaleSection({ id }: { id: string }) {
  const supabase = await createServerClient()
  const [{ data: h }, { data: linked }, { data: saleRow }, { suggestions }] = await Promise.all([
    supabase
      .from('harvest_stats')
      .select(
        'harvest_date, method, quantity, unit, sale_id, sale_date, sale_rate, market_name_sold, buyer, transport_cost, revenue, net_revenue, estimated_revenue, expected_at_sale',
      )
      .eq('id', id)
      .maybeSingle(),
    supabase.from('market_rates').select('market_name, rate').eq('harvest_id', id).eq('source', 'sale_form').maybeSingle(),
    supabase.from('sales').select('notes').eq('harvest_id', id).maybeSingle(),
    loadSuggestions(supabase),
  ])
  if (!h) return null
  const qty = Number(h.quantity)
  const common = { harvestId: id, method: h.method as 'mudi' | 'ton', qty, minDate: h.harvest_date as string, suggestions }

  if (!h.sale_id) {
    const est = h.estimated_revenue as number | null
    return (
      <Card className="space-y-3 p-4">
        <p className="text-sm">
          <T>Not sold</T> ·{' '}
          {est !== null ? (
            <>
              <T>expected</T> {formatINR(Number(est))} <T>at latest rate</T>
            </>
          ) : (
            <T>No market rate yet</T>
          )}
        </p>
        <SaleForm {...common} defaults={{ sale_date: todayIST() }} triggerLabel="Record sale" />
      </Card>
    )
  }

  const defaults = {
    sale_date: h.sale_date as string,
    sale_rate: h.sale_rate as number,
    sale_market_name: h.market_name_sold as string | null,
    buyer: h.buyer as string | null,
    transport_cost: h.transport_cost as number,
    sale_notes: (saleRow?.notes as string | null) ?? null,
  }
  return (
    <div className="space-y-3">
      <SaleCard
        s={{
          sale_date: h.sale_date,
          sale_rate: Number(h.sale_rate),
          unit: h.unit,
          market_name_sold: h.market_name_sold,
          buyer: h.buyer,
          transport_cost: Number(h.transport_cost),
          revenue: Number(h.revenue),
          net_revenue: Number(h.net_revenue),
          expected_at_sale: h.expected_at_sale === null ? null : Number(h.expected_at_sale),
        }}
      />
      <SaleForm
        key={`${h.sale_date}|${h.sale_rate}|${h.market_name_sold}|${h.buyer}|${h.transport_cost}|${saleRow?.notes}`}
        {...common}
        defaults={defaults}
        marketDefaults={linked ? { market_name: linked.market_name, market_rate: linked.rate } : undefined}
        triggerLabel="Edit sale"
      />
      <DeleteSaleButton harvestId={id} />
    </div>
  )
}

async function Content({ params, searchParams }: Props) {
  const { id } = await params
  const { notice } = await searchParams
  const text = Array.isArray(notice) ? notice[0] : notice
  return (
    <>
      {text && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">{text}</p>}
      <Link href={`/reports/${id}`} className="block text-sm underline">
        View harvest report
      </Link>
      <SaleSection id={id} />
      <HarvestFormLoader harvestId={id} />
      <DeleteHarvestButton id={id} />
    </>
  )
}

export default function Page({ params, searchParams }: Props) {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">🥥 <T>Edit harvest</T></h1>
      <Suspense fallback={<Loading />}>
        <Content params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  )
}
