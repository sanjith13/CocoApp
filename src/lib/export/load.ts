import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAll } from '@/lib/supabase/paged'
import { todayIST } from '@/lib/domain/dates'
import type { FarmInfo, HarvestExportRow, YearData } from './sheets'

type Scope = { year: number; farm: string | 'all' }

function must<T>(r: { data: T; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`export: ${what}: ${r.error.message}`)
  return r.data
}

const istStamp = () => `${todayIST()} ${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())}`

/** Everything the yearly workbook needs, read through the caller's RLS client. */
export async function loadYearData(supabase: SupabaseClient, { year, farm }: Scope): Promise<YearData> {
  const start = `${year}-01-01`
  const end = `${year}-12-31`
  const nextStart = `${year + 1}-01-01`

  let fq = supabase.from('farms').select('id, name, acreage, active')
  fq = farm === 'all' ? fq.eq('active', true) : fq.eq('id', farm)
  const farmRows = must(await fq.order('name').order('id'), 'farms') as { id: string; name: string; acreage: string; active: boolean }[]
  const ids = farmRows.map((f) => f.id)

  const meta = {
    farmLabel: farm === 'all' ? 'All farms' : (farmRows[0]?.name ?? 'Unknown farm'),
    generatedAt: istStamp(),
  }
  const empty: YearData = {
    year, meta, farms: [], harvests: [], sales: [], expenses: [], shares: [], money: [], weather: [], fertilizer: [],
    npk: [], pests: [], rates: [], mandi: [], rateAvg: {},
  }
  if (!ids.length) return empty

  const treeDate = todayIST() < end ? todayIST() : end
  const trees = await Promise.all(
    ids.map(async (id) => {
      const r = await supabase.rpc('tree_count_on', { p_farm: id, p_date: treeDate })
      return Number(must(r, 'tree_count_on') ?? 0)
    }),
  )
  const farms: FarmInfo[] = farmRows.map((f, i) => ({ id: f.id, name: f.name, acreage: f.acreage, trees: trees[i], active: f.active }))

  const all = async (make: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>, what: string) =>
    must(await fetchAll(make as never, 1000, 200), what) as Record<string, any>[] // eslint-disable-line @typescript-eslint/no-explicit-any

  const [harvests, sales, shares, apps, money, weather, fertilizer, pests, rates, mandi, npkRes] = await Promise.all([
    all((a, b) => supabase.from('harvest_stats').select('*').in('farm_id', ids).gte('harvest_date', start).lte('harvest_date', end).order('harvest_date').order('id').range(a, b), 'harvests'),
    all((a, b) => supabase.from('harvest_stats').select('*').in('farm_id', ids).gte('sale_date', start).lte('sale_date', end).order('sale_date').order('id').range(a, b), 'sales'),
    all((a, b) => supabase.from('expense_shares').select('id, expense_id, farm_id, amount, expenses!inner(id, date, category, amount, notes)').in('farm_id', ids).gte('expenses.date', start).lte('expenses.date', end).order('id').range(a, b), 'expense shares'),
    all((a, b) => supabase.from('fertilizer_applications').select('id, expense_id').in('farm_id', ids).not('expense_id', 'is', null).order('id').range(a, b), 'fertilizer links'),
    all((a, b) => supabase.from('farm_money_monthly').select('*').in('farm_id', ids).gte('month', start).lte('month', end).order('farm_id').order('month').range(a, b), 'money'),
    all((a, b) => supabase.from('weather_monthly').select('*').in('farm_id', ids).gte('month', start).lte('month', end).order('farm_id').order('month').range(a, b), 'weather'),
    all((a, b) => supabase.from('fertilizer_npk').select('*').in('farm_id', ids).gte('date', start).lte('date', end).order('date').order('id').range(a, b), 'fertilizer'),
    all((a, b) => supabase.from('pest_incidents').select('*').in('farm_id', ids).gte('date', start).lte('date', end).order('date').order('id').range(a, b), 'pests'),
    all((a, b) => supabase.from('market_rate_monthly_range').select('*').gte('month', start).lte('month', end).order('rate_type').order('month').range(a, b), 'market rates'),
    all((a, b) => supabase.from('mandi_prices').select('arrival_date, market, commodity, modal_price').gte('arrival_date', start).lt('arrival_date', nextStart).order('arrival_date').order('id').range(a, b), 'mandi prices'),
    supabase.rpc('npk_progress', { p_year: year }),
  ])

  const fertExpenseIds = new Set(apps.map((a) => a.expense_id))
  const expMap = new Map<string, Record<string, unknown>>()
  for (const s of shares) {
    const e = s.expenses as { id: string; date: string; category: string; amount: string; notes: string | null }
    if (e && !expMap.has(e.id)) expMap.set(e.id, { ...e, source: fertExpenseIds.has(e.id) ? 'fertilizer log' : 'manual' })
  }

  const rateAvg: YearData['rateAvg'] = {}
  const rateKeys = [...ids, ...(ids.length > 1 ? ['all'] : [])]
  await Promise.all(
    rateKeys.map(async (k) => {
      const r = await supabase.rpc('selling_rate_avg', { p_year: year, p_farm: k === 'all' ? null : k })
      const row = (must(r, 'selling_rate_avg') as { avg_per_nut: unknown; avg_per_ton: unknown }[] | null)?.[0]
      rateAvg[k] = row ? { avg_per_nut: row.avg_per_nut, avg_per_ton: row.avg_per_ton } : undefined
    }),
  )

  const idSet = new Set(ids)
  const npk = ((must(npkRes, 'npk_progress') as { farm_id: string }[] | null) ?? []).filter((n) => idSet.has(n.farm_id))

  return {
    year, meta, farms, harvests, sales,
    expenses: [...expMap.values()],
    shares,
    money, weather, fertilizer, npk, pests, rates, mandi, rateAvg,
  }
}

/** Harvest rows (harvest_stats) with farm names; 'all' = every farm the user owns. */
export async function loadHarvests(
  supabase: SupabaseClient,
  { from, to, farm, unsold }: { from: string; to: string; farm: string | 'all'; unsold: boolean },
): Promise<HarvestExportRow[]> {
  const farmRows = must(await supabase.from('farms').select('id, name'), 'farms') as { id: string; name: string }[]
  const names = new Map(farmRows.map((f) => [f.id, f.name]))
  const rows = must(
    await fetchAll(
      (a, b) => {
        let q = supabase.from('harvest_stats').select('*').gte('harvest_date', from).lte('harvest_date', to)
        if (farm !== 'all') q = q.eq('farm_id', farm)
        if (unsold) q = q.is('sale_id', null)
        return q.order('harvest_date').order('id').range(a, b)
      },
      1000,
      200,
    ),
    'harvests',
  )
  return rows.map((r) => ({ ...r, farm: names.get(r.farm_id) ?? '' }))
}
