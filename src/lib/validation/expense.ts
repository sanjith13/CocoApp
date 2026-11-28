import { z } from 'zod'
import { blankToUndefined, isoDate, num, optionalText } from './common'

export const EXPENSE_CATEGORIES = ['labour', 'fertilizer', 'pesticide', 'irrigation', 'transport', 'equipment', 'other'] as const

const cents = (n: number) => Math.round(n * 100)

// Input is the raw form as a plain object. The action must pass
// `{ ...Object.fromEntries(form), farm_id: form.getAll('farm_id') }` so repeated `farm_id`
// checkbox values arrive as an array; per-farm amounts come from `share_<farmId>` fields.
export const expenseSchema = z
  .looseObject({
    date: isoDate,
    // Free text so farmers can add their own; stored lowercase so "Labour" and "labour" group together.
    category: z
      .string()
      .trim()
      .min(1, 'Enter a category')
      .max(40, 'Max 40 characters')
      .transform((v) => v.toLowerCase()),
    amount: num()
      .pipe(z.number().positive('Must be above 0').max(99999999, 'Too large'))
      .transform((v) => Math.round(v * 100) / 100),
    notes: optionalText,
    farm_id: z.preprocess(
      (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]),
      z.array(z.string()),
    ),
  })
  .transform((raw, ctx) => {
    const { farm_id, amount, ...rest } = raw
    const ids = [...new Set(farm_id.map((s) => s.trim()).filter(Boolean))]
    const fail = (path: string, message: string) => {
      ctx.issues.push({ code: 'custom', message, input: raw, path: [path] })
      return z.NEVER
    }
    if (ids.length === 0) return fail('farm_id', 'Choose at least one farm')

    const shares: { farm_id: string; amount: number }[] = []
    for (const id of ids) {
      const field = (raw as Record<string, unknown>)['share_' + id]
      const text = blankToUndefined(field)
      if (text === undefined) {
        // A lone farm needs no share field; otherwise a blank share counts as 0.
        shares.push({ farm_id: id, amount: ids.length === 1 ? amount : 0 })
        continue
      }
      const n = Number(text)
      if (!Number.isFinite(n) || n < 0) return fail('shares', 'Each share must be 0 or more')
      if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return fail('shares', 'Shares can have at most 2 decimals')
      shares.push({ farm_id: id, amount: Math.round(n * 100) / 100 })
    }
    if (shares.reduce((s, x) => s + cents(x.amount), 0) !== cents(amount)) {
      return fail('shares', 'Shares must add up to the total')
    }
    return { date: rest.date, category: rest.category, amount, notes: rest.notes, shares }
  })

export type ExpenseInput = z.output<typeof expenseSchema>
