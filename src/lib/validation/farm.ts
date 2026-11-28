import { z } from 'zod'
import { blankToUndefined, num, optionalText } from './common'

const count = z.preprocess(
  blankToUndefined,
  z.coerce.number({ error: 'Required' }).int('Must be a whole number').min(0, 'Cannot be negative'),
)

// Optional NPK target (grams per tree per year); blank means use the default.
const npkTarget = z
  .preprocess(blankToUndefined, z.coerce.number({ error: 'Must be a number' }).min(0, 'Cannot be negative').max(1000000, 'Too large').nullish())
  .transform((v) => v ?? null)

export const farmSchema = z.object({
  npk_target_n_g: npkTarget,
  npk_target_p_g: npkTarget,
  npk_target_k_g: npkTarget,
  name: z.string().trim().min(1, 'Name is required').max(80, 'Max 80 characters'),
  location_text: optionalText,
  latitude: num().pipe(z.number().min(-90).max(90)),
  longitude: num().pipe(z.number().min(-180).max(180)),
  acreage: num().pipe(z.number().min(0, 'Cannot be negative')),
  tree_count: count,
  soil_type: optionalText,
})

export const varietySchema = z.object({
  variety_name: z.string().trim().min(1, 'Variety name is required').max(80),
  tree_count: count,
})

export const treeCountChangeSchema = z.object({
  tree_count: count,
  effective_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date'),
})

export type FarmInput = z.infer<typeof farmSchema>
export type VarietyInput = z.infer<typeof varietySchema>
