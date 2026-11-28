import { z } from 'zod'
import { billableNuts } from '../domain/harvest'
import { blankToUndefined, isoDate, optionalText } from './common'
import { buildMarketRate, checkMarketPair, marketPairFields, saleLooseFields } from './sale'
import type { MarketRateRow, SaleRow } from './sale'

export type { MarketRateRow, SaleRow }

const checkbox = z.preprocess((v) => v === 'on' || v === 'true' || v === true, z.boolean())

// Blank mudi counts mean 0; steps of 0.5.
const mudiCount = z.preprocess(
  blankToUndefined,
  z.coerce
    .number({ error: 'Must be a number' })
    .min(0, 'Cannot be negative')
    .refine((v) => Number.isInteger(v * 2), 'Use steps of 0.5')
    .default(0),
)

const looseNuts = z.preprocess(
  blankToUndefined,
  z.coerce
    .number({ error: 'Must be a number' })
    .int('Must be a whole number')
    .min(0, 'Cannot be negative')
    .max(199, 'Must be under 200')
    .default(0),
)

const weightTon = z.preprocess(
  blankToUndefined,
  z.coerce
    .number({ error: 'Must be a number' })
    .positive('Must be above 0')
    .refine((v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6, 'Max 3 decimals')
    .optional(),
)

export const harvestSchema = z
  .object({
    farm_id: z.string().min(1, 'Choose a farm'),
    harvest_date: isoDate,
    method: z.enum(['mudi', 'ton']),
    large_mudi: mudiCount,
    large_loose: looseNuts,
    small_mudi: mudiCount,
    small_loose: looseNuts,
    weight_ton: weightTon,
    notes: optionalText,
    sold_today: checkbox.default(false),
    ...saleLooseFields,
    ...marketPairFields,
  })
  .superRefine((d, ctx) => {
    const fail = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })
    if (d.method === 'mudi') {
      if (d.weight_ton !== undefined) fail('weight_ton', 'Not allowed for the mudi method')
      if (
        billableNuts({
          largeMudi: d.large_mudi,
          largeLoose: d.large_loose,
          smallMudi: d.small_mudi,
          smallLoose: d.small_loose,
        }) === 0
      ) {
        fail('large_mudi', 'Enter Large or Small mudi')
      }
    } else {
      if (d.weight_ton === undefined) fail('weight_ton', 'Required')
      for (const k of ['large_mudi', 'large_loose', 'small_mudi', 'small_loose'] as const) {
        if (d[k] !== 0) fail(k, 'Not allowed for the ton method')
      }
    }
    if (d.sold_today) {
      if (d.sale_rate === undefined) fail('sale_rate', 'Required')
      if (d.sale_date === undefined) fail('sale_date', 'Required')
      else if (d.sale_date < d.harvest_date) fail('sale_date', 'Sale date cannot be before the harvest date')
    }
    checkMarketPair(d, ctx)
  })

export type HarvestInput = z.infer<typeof harvestSchema>

export type HarvestRow = {
  farm_id: string
  harvest_date: string
  method: 'mudi' | 'ton'
  large_mudi: number
  large_loose: number
  small_mudi: number
  small_loose: number
  weight_ton: number | null
  notes: string | null
}

export function buildHarvestWrites(input: HarvestInput): {
  harvest: HarvestRow
  sale: SaleRow | null
  marketRate: MarketRateRow | null
} {
  const harvest: HarvestRow = {
    farm_id: input.farm_id,
    harvest_date: input.harvest_date,
    method: input.method,
    large_mudi: input.large_mudi,
    large_loose: input.large_loose,
    small_mudi: input.small_mudi,
    small_loose: input.small_loose,
    weight_ton: input.method === 'ton' ? (input.weight_ton ?? null) : null,
    notes: input.notes,
  }
  const sale: SaleRow | null =
    input.sold_today && input.sale_rate !== undefined && input.sale_date !== undefined
      ? {
          sale_date: input.sale_date,
          rate: input.sale_rate,
          market_name: input.sale_market_name,
          buyer: input.buyer,
          transport_cost: input.transport_cost,
          notes: input.sale_notes,
        }
      : null
  return { harvest, sale, marketRate: buildMarketRate(input, input.method, input.harvest_date, 'harvest_form') }
}
