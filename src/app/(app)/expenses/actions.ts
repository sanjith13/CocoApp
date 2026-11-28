'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createServerClient } from '@/lib/supabase/server'
import { uuidSchema } from '@/lib/validation/common'
import { expenseSchema } from '@/lib/validation/expense'

export type ExpenseActionResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> }

const RPC_FIELD_ERRORS: Record<string, [string, string]> = {
  'choose at least one farm': ['farm_id', 'Choose at least one farm'],
  'a farm appears twice': ['farm_id', 'Each farm can only be chosen once'],
  'farm not found': ['farm_id', 'Farm not found'],
  'shares must add up to the total': ['shares', 'Shares must add up to the total'],
}

export async function saveExpense(_prev: ExpenseActionResult | null, form: FormData): Promise<ExpenseActionResult> {
  const parsed = expenseSchema.safeParse({ ...Object.fromEntries(form), farm_id: form.getAll('farm_id') })
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Please fix the highlighted fields.',
      fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]>,
    }
  }
  const { date, category, amount, notes, shares } = parsed.data
  const supabase = await createServerClient()
  const { error } = await supabase.rpc('save_expense', {
    p_date: date,
    p_category: category,
    p_amount: amount,
    p_notes: notes,
    p_shares: shares,
  })
  if (error) {
    const mapped = RPC_FIELD_ERRORS[error.message]
    if (mapped) return { ok: false, error: 'Please fix the highlighted fields.', fieldErrors: { [mapped[0]]: [mapped[1]] } }
    return { ok: false, error: error.message }
  }
  revalidatePath('/expenses')
  revalidatePath('/dashboard')
  return { ok: true }
}

export async function deleteExpense(id: string): Promise<ExpenseActionResult> {
  const parsed = uuidSchema.safeParse(id)
  if (!parsed.success) return { ok: false, error: 'Invalid expense' }
  const supabase = await createServerClient()
  const { error } = await supabase.from('expenses').delete().eq('id', parsed.data)
  if (error) return { ok: false, error: error.message }
  revalidatePath('/expenses')
  revalidatePath('/dashboard')
  return { ok: true }
}
