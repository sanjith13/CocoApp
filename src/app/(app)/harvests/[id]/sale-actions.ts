'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createServerClient } from '@/lib/supabase/server'
import { generateReportsAround } from '@/lib/reports/generate'
import { saleSchema, buildSaleWrites } from '@/lib/validation/sale'
import { dbFieldError } from '@/lib/domain/db-errors'

export type SaleActionResult = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string[]> }

type Supabase = Awaited<ReturnType<typeof createServerClient>>

async function regenerate(supabase: Supabase, harvestId: string) {
  // A report failure must never block the sale save.
  try {
    await generateReportsAround(supabase, { harvestId })
  } catch (e) {
    console.error('Report generation failed', e)
  }
  for (const p of ['/harvests', `/harvests/${harvestId}`, '/dashboard', '/expenses', '/reports', '/market']) {
    revalidatePath(p)
  }
}

/** Creates or updates the single sale of a harvest, plus its optional today's-market-rate row. */
export async function saveSale(_prev: SaleActionResult | null, form: FormData): Promise<SaleActionResult> {
  const parsed = saleSchema.safeParse(Object.fromEntries(form))
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Please fix the highlighted fields.',
      fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]>,
    }
  }
  const supabase = await createServerClient()
  const harvestId = parsed.data.harvest_id
  const { data: harvest } = await supabase.from('harvests').select('method').eq('id', harvestId).maybeSingle()
  if (!harvest) return { ok: false, error: 'Harvest not found' }

  const { sale, marketRate } = buildSaleWrites(parsed.data, harvest.method)
  const { data: existingSale } = await supabase.from('sales').select('id').eq('harvest_id', harvestId).maybeSingle()
  const { error } = existingSale
    ? await supabase
        .from('sales')
        .update({ ...sale, updated_at: new Date().toISOString() })
        .eq('harvest_id', harvestId)
    : await supabase.from('sales').insert({ ...sale, harvest_id: harvestId })
  if (error) {
    const friendly = dbFieldError(error.message)
    if (friendly) return { ok: false, error: friendly.text, fieldErrors: { [friendly.field]: [friendly.text] } }
    if (error.code === '23505') return { ok: false, error: 'This harvest already has a sale' }
    return { ok: false, error: error.message }
  }

  // The sale is the important record: a failed rate write only produces a warning.
  let warning: string | undefined
  const { data: existing } = await supabase
    .from('market_rates')
    .select('id')
    .eq('harvest_id', harvestId)
    .eq('source', 'sale_form')
    .maybeSingle()
  if (marketRate) {
    const { error: e } = existing
      ? await supabase.from('market_rates').update(marketRate).eq('id', existing.id)
      : await supabase.from('market_rates').insert({ ...marketRate, harvest_id: harvestId })
    if (e) warning = `Sale saved, but the market rate was not: ${e.message}`
  } else if (existing) {
    const { error: e } = await supabase.from('market_rates').delete().eq('id', existing.id)
    if (e) warning = `Sale saved, but the old market rate was not removed: ${e.message}`
  }

  await regenerate(supabase, harvestId)
  redirect(warning ? `/harvests/${harvestId}?notice=${encodeURIComponent(warning)}` : `/harvests/${harvestId}`)
}

/** Removes a harvest's sale and the market-rate row its form created. */
export async function deleteSale(harvestId: string): Promise<SaleActionResult> {
  const supabase = await createServerClient()
  const { error } = await supabase.from('sales').delete().eq('harvest_id', harvestId)
  if (error) return { ok: false, error: error.message }
  const { error: rateError } = await supabase
    .from('market_rates')
    .delete()
    .eq('harvest_id', harvestId)
    .eq('source', 'sale_form')
  if (rateError) console.error('Could not remove the sale market rate', rateError)
  await regenerate(supabase, harvestId)
  redirect(`/harvests/${harvestId}`)
}
