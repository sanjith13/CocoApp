'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createServerClient } from '@/lib/supabase/server'
import { generateReportsAround } from '@/lib/reports/generate'
import { buildHarvestWrites, harvestSchema } from '@/lib/validation/harvest'
import { dbFieldError } from '@/lib/domain/db-errors'

export type HarvestActionResult =
  | { ok: true; id?: string; warning?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> }

const DUPLICATE = 'A harvest already exists for this farm on this date'

/** Inserts or updates a harvest (id in the form means update) and its linked market rate. */
export async function saveHarvest(_prev: HarvestActionResult | null, form: FormData): Promise<HarvestActionResult> {
  const raw = Object.fromEntries(form)
  const parsed = harvestSchema.safeParse(raw)
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Please fix the highlighted fields.',
      fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]>,
    }
  }
  const { harvest, sale, marketRate } = buildHarvestWrites(parsed.data)
  const editId = typeof raw.id === 'string' && raw.id ? raw.id : null
  const supabase = await createServerClient()

  let harvestId: string
  let before: { farm_id: string; harvest_date: string } | null = null
  if (editId) {
    const { data } = await supabase.from('harvests').select('farm_id, harvest_date').eq('id', editId).maybeSingle()
    before = data
    const { error } = await supabase
      .from('harvests')
      .update({ ...harvest, updated_at: new Date().toISOString() })
      .eq('id', editId)
    if (error) return harvestError(error)
    harvestId = editId
  } else {
    const { data, error } = await supabase.from('harvests').insert(harvest).select('id').single()
    if (error || !data) return harvestError(error)
    harvestId = data.id
  }

  // The harvest is the important record: a failed sale or rate write only produces a warning.
  // Editing never creates or deletes a sale: that happens on the harvest page.
  let warning: string | undefined
  if (!editId && sale) {
    const { error } = await supabase.from('sales').insert({ ...sale, harvest_id: harvestId })
    if (error) warning = `Harvest saved, but the sale was not saved: ${error.message}. Add it from the harvest page.`
  }
  const { data: existing } = await supabase
    .from('market_rates')
    .select('id')
    .eq('harvest_id', harvestId)
    .eq('source', 'harvest_form')
    .maybeSingle()
  if (marketRate) {
    const { error } = existing
      ? await supabase.from('market_rates').update(marketRate).eq('id', existing.id)
      : await supabase.from('market_rates').insert({ ...marketRate, harvest_id: harvestId })
    if (error) warning = `${warning ? `${warning} ` : ''}Harvest saved, but the market rate was not: ${error.message}`
  } else if (existing) {
    const { error } = await supabase.from('market_rates').delete().eq('id', existing.id)
    if (error) {
      warning = `${warning ? `${warning} ` : ''}Harvest saved, but the old market rate was not removed: ${error.message}`
    }
  }

  // A report failure must never fail or block the harvest save.
  const farmMoved = before !== null && before.farm_id !== harvest.farm_id
  const dateMoved = before !== null && before.harvest_date !== harvest.harvest_date
  let reportFailed = false
  try {
    await generateReportsAround(supabase, {
      harvestId,
      extraAfterDates: before && dateMoved && !farmMoved ? [before.harvest_date] : [],
    })
  } catch (e) {
    reportFailed = true
    console.error('Report generation failed', e)
  }
  if (before && farmMoved) {
    // The old farm lost a harvest: its next harvest's period start has moved.
    try {
      await generateReportsAround(supabase, { farmId: before.farm_id, extraAfterDates: [before.harvest_date] })
    } catch (e) {
      console.error('Report generation failed for the previous farm', e)
    }
  }

  revalidatePath('/harvests')
  revalidatePath('/market')
  revalidatePath('/reports')
  revalidatePath('/dashboard')
  revalidatePath('/expenses')
  revalidatePath(`/harvests/${harvestId}`)
  if (reportFailed) {
    const msg = 'Saved, but the report could not be generated. Open the harvest to retry.'
    redirect(`/harvests/${harvestId}?notice=${encodeURIComponent(warning ? `${warning} ${msg}` : msg)}`)
  }
  if (warning) redirect(`/harvests/${harvestId}?notice=${encodeURIComponent(warning)}`)
  redirect(editId ? '/harvests' : `/reports/${harvestId}`)
}

function harvestError(error: { code?: string; message: string } | null): HarvestActionResult {
  if (error?.code === '23505') {
    return { ok: false, error: DUPLICATE, fieldErrors: { harvest_date: [DUPLICATE] } }
  }
  const friendly = error ? dbFieldError(error.message) : null
  if (friendly) return { ok: false, error: friendly.text, fieldErrors: { [friendly.field]: [friendly.text] } }
  return { ok: false, error: error?.message ?? 'Could not save harvest' }
}

export async function deleteHarvest(id: string): Promise<HarvestActionResult> {
  const supabase = await createServerClient()
  const { data: before } = await supabase.from('harvests').select('farm_id, harvest_date').eq('id', id).maybeSingle()
  const { error } = await supabase.from('harvests').delete().eq('id', id)
  if (error) return { ok: false, error: error.message }
  // The deleted harvest's report cascades; the next harvest's period start has moved.
  if (before) {
    try {
      await generateReportsAround(supabase, { farmId: before.farm_id, extraAfterDates: [before.harvest_date] })
    } catch (e) {
      console.error('Report generation failed', e)
    }
  }
  revalidatePath('/harvests')
  revalidatePath('/market')
  revalidatePath('/reports')
  redirect('/harvests')
}
