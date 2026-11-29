'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAdminUser } from '@/lib/auth/admin'
import { uuidSchema } from '@/lib/validation/common'
import { applicationSchema, builtinFertilizerSchema, fertilizerSchema } from '@/lib/validation/fertilizer'
import { applicationIdSchema } from '@/lib/validation/fertilizer-effect'

export type FertilizerActionResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> }

function invalid(error: z.ZodError): FertilizerActionResult {
  return {
    ok: false,
    error: 'Please fix the highlighted fields.',
    fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[]>,
  }
}

const RPC_FIELD_ERRORS: Record<string, [string, string]> = {
  'farm not found': ['farm_id', 'Farm not found'],
  'fertilizer not found': ['fertilizer_id', 'Fertilizer not found'],
  'enter loads and price per load': ['loads', 'Enter loads and price per load'],
  'enter quantity in kg': ['quantity_kg', 'Enter quantity in kg'],
}

export async function saveApplication(
  _prev: FertilizerActionResult | null,
  form: FormData,
): Promise<FertilizerActionResult> {
  const parsed = applicationSchema.safeParse(Object.fromEntries(form))
  if (!parsed.success) return invalid(parsed.error)
  const d = parsed.data
  const supabase = await createServerClient()
  const { error } = await supabase.rpc('save_fertilizer_application', {
    p_farm: d.farm_id,
    p_date: d.date,
    p_fertilizer: d.fertilizer_id,
    p_quantity_kg: d.quantity_kg,
    p_loads: d.loads,
    p_price_per_load: d.price_per_load,
    p_cost: d.cost,
    p_notes: d.notes,
  })
  if (error) {
    const mapped = RPC_FIELD_ERRORS[error.message]
    if (mapped) {
      return { ok: false, error: 'Please fix the highlighted fields.', fieldErrors: { [mapped[0]]: [mapped[1]] } }
    }
    return { ok: false, error: 'Could not save the application.' }
  }
  revalidatePath('/fertilizer')
  revalidatePath('/expenses')
  revalidatePath('/dashboard')
  return { ok: true }
}

export async function saveFertilizer(
  _prev: FertilizerActionResult | null,
  form: FormData,
): Promise<FertilizerActionResult> {
  const parsed = fertilizerSchema.safeParse(Object.fromEntries(form))
  if (!parsed.success) return invalid(parsed.error)
  const supabase = await createServerClient()
  const { error } = await supabase.from('fertilizer_master').insert(parsed.data)
  if (error) return { ok: false, error: error.message }
  revalidatePath('/fertilizer/master')
  revalidatePath('/fertilizer')
  return { ok: true }
}

export type EffectRow = {
  method: string
  window_label: string
  harvests: number
  avg_per_tree: number | null
  change_pct: number | null
}

/** Loads the before/after rows for one application (RLS client), on demand. */
export async function getFertilizerEffect(
  applicationId: string,
): Promise<{ ok: true; rows: EffectRow[] } | { ok: false; error: string }> {
  const id = applicationIdSchema.safeParse(applicationId)
  if (!id.success) return { ok: false, error: 'Invalid application' }
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('fertilizer_effect', { p_application: id.data })
  if (error) return { ok: false, error: error.message }
  return { ok: true, rows: (data ?? []) as EffectRow[] }
}

export async function deleteApplication(id: string): Promise<FertilizerActionResult> {
  const parsed = uuidSchema.safeParse(id)
  if (!parsed.success) return { ok: false, error: 'Invalid application' }
  const supabase = await createServerClient()
  const { error } = await supabase.from('fertilizer_applications').delete().eq('id', parsed.data)
  if (error) return { ok: false, error: error.message }
  revalidatePath('/fertilizer')
  revalidatePath('/expenses')
  revalidatePath('/dashboard')
  return { ok: true }
}

/** Admin-only: edits Tamil name, NPK % and kg per load of a built-in fertilizer (past applications keep their snapshot). */
export async function updateBuiltinFertilizer(
  _prev: FertilizerActionResult | null,
  form: FormData,
): Promise<FertilizerActionResult> {
  if (!(await getAdminUser())) return { ok: false, error: 'Not allowed' }
  const parsed = builtinFertilizerSchema.safeParse(Object.fromEntries(form))
  if (!parsed.success) return invalid(parsed.error)
  const { id, kg_per_load, ...rest } = parsed.data
  const patch = kg_per_load === undefined ? rest : { ...rest, kg_per_load }
  const { data, error } = await createAdminClient()
    .from('fertilizer_master')
    .update(patch)
    .eq('id', id)
    .is('user_id', null)
    .select('id')
  if (error) return { ok: false, error: 'Could not update the fertilizer.' }
  if (!data?.length) return { ok: false, error: 'Built-in fertilizer not found' }
  revalidatePath('/fertilizer/master')
  revalidatePath('/fertilizer')
  return { ok: true }
}
