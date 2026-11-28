import { z } from 'zod'
import { blankToUndefined, isoDate, optionalText, uuidSchema } from './common'

export type MarketRateRow = {
  market_name: string
  date: string
  rate_type: 'whole_nut_per_nut' | 'dehusked_per_ton'
  rate: number
  source: 'harvest_form' | 'sale_form'
}

export type SaleRow = {
  sale_date: string
  rate: number
  market_name: string | null
  buyer: string | null
  transport_cost: number
  notes: string | null
}

const optionalPositive = z.preprocess(
  blankToUndefined,
  z.coerce.number({ error: 'Must be a number' }).positive('Must be above 0').optional(),
)

export const transportCost = z.preprocess(
  blankToUndefined,
  z.coerce.number({ error: 'Must be a number' }).min(0, 'Cannot be negative').default(0),
)

/** Today's market rate pair (optional): a rate needs a market name. */
export const marketPairFields = { market_name: optionalText, market_rate: optionalPositive }

export function checkMarketPair(d: { market_name: string | null; market_rate?: number }, ctx: z.RefinementCtx) {
  if (d.market_rate !== undefined && !d.market_name) {
    ctx.addIssue({ code: 'custom', path: ['market_name'], message: 'Market name is required to save the rate' })
  }
}

export function rateTypeFor(method: 'mudi' | 'ton'): MarketRateRow['rate_type'] {
  return method === 'mudi' ? 'whole_nut_per_nut' : 'dehusked_per_ton'
}

export function buildMarketRate(
  d: { market_name: string | null; market_rate?: number },
  method: 'mudi' | 'ton',
  date: string,
  source: MarketRateRow['source'],
): MarketRateRow | null {
  if (d.market_rate === undefined || !d.market_name) return null
  return { market_name: d.market_name, date, rate_type: rateTypeFor(method), rate: d.market_rate, source }
}

// Sale inputs shared by the harvest form and the standalone sale form; optional here, required by saleSchema.
export const saleLooseFields = {
  sale_date: z.preprocess(blankToUndefined, isoDate.optional()),
  sale_rate: optionalPositive,
  sale_market_name: optionalText,
  buyer: optionalText,
  transport_cost: transportCost,
  sale_notes: optionalText,
}

export const saleSchema = z
  .object({
    harvest_id: uuidSchema,
    ...saleLooseFields,
    sale_date: isoDate,
    sale_rate: z.preprocess(
      blankToUndefined,
      z.coerce.number({ error: 'Required' }).positive('Must be above 0'),
    ),
    ...marketPairFields,
  })
  .superRefine(checkMarketPair)

export type SaleInput = z.infer<typeof saleSchema>

export function buildSaleWrites(
  input: SaleInput,
  method: 'mudi' | 'ton',
): { sale: SaleRow; marketRate: MarketRateRow | null } {
  return {
    sale: {
      sale_date: input.sale_date,
      rate: input.sale_rate,
      market_name: input.sale_market_name,
      buyer: input.buyer,
      transport_cost: input.transport_cost,
      notes: input.sale_notes,
    },
    marketRate: buildMarketRate(input, method, input.sale_date, 'sale_form'),
  }
}
