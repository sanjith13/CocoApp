import { createServerClient } from '@/lib/supabase/server'
import { mergeMarketNames } from '@/lib/validation/market'

type Supabase = Awaited<ReturnType<typeof createServerClient>>

const distinct = (xs: (string | null)[]) => [...new Set(xs.map((x) => x?.trim() ?? '').filter(Boolean))]

/** Recent market names and buyers for the datalist suggestions. */
export async function loadSuggestions(supabase: Supabase) {
  const [ratesRes, salesRes] = await Promise.all([
    supabase
      .from('market_rates')
      .select('market_name')
      .order('date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(100),
    supabase.from('sales').select('buyer, market_name').order('created_at', { ascending: false }).limit(200),
  ])
  const recentNames = [...new Set((ratesRes.data ?? []).map((r) => r.market_name))]
  const salesRows = salesRes.data ?? []
  return {
    recentNames,
    suggestions: {
      markets: mergeMarketNames([...distinct(salesRows.map((r) => r.market_name)), ...recentNames]),
      buyers: distinct(salesRows.map((r) => r.buyer)),
    },
  }
}
