import { z } from 'zod'
import { blankToUndefined, isoDate, optionalText } from './common'

const unitEnum = z.enum(['kg', 'load'], { error: 'Invalid unit' })

// Optional number: blank/missing -> null; present values validated with `inner`.
const optNum = (inner: z.ZodNumber) =>
  z.preprocess(blankToUndefined, z.coerce.number({ error: 'Must be a number' }).pipe(inner).nullish()).transform(
    (v) => v ?? null,
  )

const twoDecimals = (v: number) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6

const kgField = optNum(z.number().positive('Must be above 0').max(99999999, 'Too large'))
const loadsField = optNum(
  z.number().positive('Must be above 0').max(10000, 'Too large').refine(twoDecimals, 'Max 2 decimals'),
)
const priceField = optNum(
  z.number().min(0, 'Cannot be negative').max(10000000, 'Too large').refine(twoDecimals, 'Max 2 decimals'),
)
const costField = optNum(
  z.number().min(0, 'Cannot be negative').max(99999999, 'Too large').refine(twoDecimals, 'Max 2 decimals'),
)
// loads (<= 10000) x kg_per_load (<= 9999) stays below the numeric(10,2) quantity_kg max.
const kgPerLoadField = optNum(z.number().positive('Must be above 0').max(9999, 'Too large'))

export const applicationSchema = z
  .object({
    farm_id: z.string().min(1, 'Choose a farm'),
    date: isoDate,
    fertilizer_id: z.string().min(1, 'Choose a fertilizer'),
    unit: unitEnum.default('kg'),
    quantity_kg: kgField,
    loads: loadsField,
    price_per_load: priceField,
    cost: costField,
    notes: optionalText,
  })
  .superRefine((v, ctx) => {
    const add = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })
    if (v.unit === 'load') {
      if (v.loads === null) add('loads', 'Enter loads')
      if (v.price_per_load === null) add('price_per_load', 'Enter price per load')
      if (v.quantity_kg !== null) add('quantity_kg', 'Leave blank for load fertilizers')
      if (v.cost !== null) add('cost', 'Leave blank for load fertilizers')
    } else {
      if (v.quantity_kg === null) add('quantity_kg', 'Required')
      if (v.loads !== null) add('loads', 'Leave blank for kg fertilizers')
      if (v.price_per_load !== null) add('price_per_load', 'Leave blank for kg fertilizers')
    }
  })

const pct = () =>
  z.preprocess(
    blankToUndefined,
    z.coerce.number({ error: 'Must be a number' }).min(0, 'Min 0').max(100, 'Max 100').default(0),
  )

export const fertilizerSchema = z
  .object({
    name: z.string().trim().min(1, 'Required'),
    name_ta: optionalText,
    n_pct: pct(),
    p_pct: pct(),
    k_pct: pct(),
    unit: unitEnum.default('kg'),
    kg_per_load: kgPerLoadField,
  })
  .superRefine((v, ctx) => {
    if (v.unit === 'load' && v.kg_per_load === null) {
      ctx.addIssue({ code: 'custom', path: ['kg_per_load'], message: 'Enter kg per load' })
    }
  })
  .transform((v) => ({ ...v, kg_per_load: v.unit === 'load' ? v.kg_per_load : null }))

export type ApplicationInput = z.infer<typeof applicationSchema>
export type FertilizerInput = z.infer<typeof fertilizerSchema>

// Admin edit of a built-in row: Tamil name and NPK % always; kg_per_load only when provided (load types).
const requiredPct = () =>
  z.preprocess(blankToUndefined, z.coerce.number({ error: 'Must be a number' }).min(0, 'Min 0').max(100, 'Max 100'))

export const builtinFertilizerSchema = z.object({
  id: z.string().uuid('Invalid id'),
  name_ta: optionalText,
  n_pct: requiredPct(),
  p_pct: requiredPct(),
  k_pct: requiredPct(),
  kg_per_load: z
    .preprocess(blankToUndefined, z.coerce.number({ error: 'Must be a number' }).positive('Must be above 0').max(9999, 'Too large').optional()),
})
