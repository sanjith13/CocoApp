import type { createServerClient } from '@/lib/supabase/server'
import { num } from '@/lib/domain/dashboard'
import { fetchAll } from '@/lib/supabase/paged'
import {
  distinctMonthCount,
  pctVs,
  seasonalHint,
  sellRateTypes,
  unsoldSummary,
  type SeasonalHint,
  type SellRateType,
  type UnsoldLot,
} from '@/lib/domain/market'

type Client = Awaited<ReturnType<typeof createServerClient>>

export type KpiRow = {
  rate_type: string
  latest: number | null
  latest_date: string | null
  avg7: number | null
  avg30: number | null
  avgYear: number | null
  high: number | null
  low: number | null
}

export type SellLine = {
  type: SellRateType
  kpi: KpiRow
  pct30: number | null
  pctYear: number | null
  lots: number
  quantity: number
  value_now: number | null
  value_at_avg: number | null
  hint: SeasonalHint | null
}

export type SellData = {
  kpis: KpiRow[]
  lines: SellLine[]
  unsoldLots: number
  unsoldNuts: number
  unsoldTons: number
  farms: string[]
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function loadKpis(supabase: Client, year: number): Promise<{ kpis: KpiRow[]; error?: string }> {
  const { data, error } = await supabase.rpc('market_kpis', { p_year: year })
  if (error) return { kpis: [], error: error.message }
  return {
    kpis: ((data ?? []) as any[]).map((r) => ({
      rate_type: r.rate_type,
      latest: num(r.latest_rate),
      latest_date: r.latest_date ?? null,
      avg7: num(r.avg_7d),
      avg30: num(r.avg_30d),
      avgYear: num(r.avg_year),
      high: num(r.high_year),
      low: num(r.low_year),
    })),
  }
}

export async function loadSellOrHold(
  supabase: Client,
  year: number,
  farm: string | null,
): Promise<{ data?: SellData; error?: string }> {
  const [k, unsoldQ, farmsQ, ratesQ, seasonalQ, monthsQ] = await Promise.all([
    loadKpis(supabase, year),
    fetchAll((a, b) => {
      let q: any = supabase
        .from('harvest_stats')
        .select('id, farm_id, method, quantity, estimated_revenue')
        .is('sale_id', null)
      if (farm) q = q.eq('farm_id', farm)
      return q.order('harvest_date').order('id').range(a, b)
    }),
    supabase.from('farms').select('id, name'),
    fetchAll((a, b) => supabase.from('market_rates').select('rate_type, rate').order('id').range(a, b)),
    supabase.from('market_rate_seasonal').select('rate_type, cal_month, avg_rate, months'),
    fetchAll((a, b) =>
      supabase.from('market_rate_monthly_range').select('rate_type, month').order('rate_type').order('month').range(a, b),
    ),
  ])
  const err = k.error ?? unsoldQ.error?.message ?? farmsQ.error?.message ?? ratesQ.error?.message ?? seasonalQ.error?.message ?? monthsQ.error?.message
  if (err) return { error: err }

  const farmName = new Map((farmsQ.data ?? []).map((f) => [f.id as string, f.name as string]))
  const unsold: (UnsoldLot & { farm_id: string })[] = unsoldQ.data.map((r) => ({
    farm_id: r.farm_id,
    method: r.method,
    quantity: num(r.quantity) ?? 0,
    estimated_revenue: num(r.estimated_revenue),
    farm_name: farmName.get(r.farm_id) ?? '',
  }))
  const kpiBy = new Map(k.kpis.map((r) => [r.rate_type, r]))
  const types = sellRateTypes(unsold, new Set(k.kpis.map((r) => r.rate_type)))

  const lines: SellLine[] = types.map((type) => {
    const kpi = kpiBy.get(type)!
    const method = type === 'whole_nut_per_nut' ? 'mudi' : 'ton'
    const lots = unsold.filter((u) => u.method === method)
    const s = unsoldSummary(lots, {
      whole_nut_per_nut: type === 'whole_nut_per_nut' ? kpi.avgYear : null,
      dehusked_per_ton: type === 'dehusked_per_ton' ? kpi.avgYear : null,
    })
    const rates = ratesQ.data.filter((r) => r.rate_type === type).map((r) => Number(r.rate))
    const overall = rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : 0
    const seasonal = (seasonalQ.data ?? [])
      .filter((r) => r.rate_type === type)
      .map((r) => ({ cal_month: Number(r.cal_month), avg_rate: Number(r.avg_rate), months: Number(r.months) }))
    const hint = seasonalHint(seasonal, overall, distinctMonthCount(monthsQ.data.filter((r) => r.rate_type === type)))
    return {
      type,
      kpi,
      pct30: pctVs(kpi.latest, kpi.avg30),
      pctYear: pctVs(kpi.latest, kpi.avgYear),
      lots: s.lots,
      quantity: method === 'mudi' ? s.nuts : s.tons,
      value_now: s.valueNow,
      value_at_avg: s.valueAtYearAvg,
      hint,
    }
  })
  const all = unsoldSummary(unsold, { whole_nut_per_nut: null, dehusked_per_ton: null })
  const farms = [...new Set(unsold.map((u) => u.farm_name).filter(Boolean))]
  return { data: { kpis: k.kpis, lines, unsoldLots: all.lots, unsoldNuts: all.nuts, unsoldTons: all.tons, farms } }
}
