export type FertilizerUnit = 'kg' | 'load'

// Default NPK target, grams per tree per year.
export const NPK_DEFAULT_G = { n: 560, p: 320, k: 1200 } as const

export type PreviewFertilizer = {
  unit: FertilizerUnit
  kg_per_load: number | null
  n_pct: number
  p_pct: number
  k_pct: number
}

export type PreviewInput = {
  quantity_kg?: number | null
  loads?: number | null
  price_per_load?: number | null
  cost?: number | null
}

export type ApplicationPreview = {
  kg: number
  cost: number | null
  n: number
  p: number
  k: number
  costPerNutrient: number | null
}

const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100
const has = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)

export function previewApplication(f: PreviewFertilizer, input: PreviewInput): ApplicationPreview | null {
  let kg: number
  let cost: number | null
  if (f.unit === 'load') {
    if (!has(f.kg_per_load) || f.kg_per_load <= 0) return null
    if (!has(input.loads) || input.loads <= 0) return null
    if (!has(input.price_per_load) || input.price_per_load < 0) return null
    kg = input.loads * f.kg_per_load
    cost = round2(input.loads * input.price_per_load)
  } else {
    if (!has(input.quantity_kg) || input.quantity_kg <= 0) return null
    kg = input.quantity_kg
    cost = has(input.cost) && input.cost >= 0 ? input.cost : null
  }
  const n = (kg * f.n_pct) / 100
  const p = (kg * f.p_pct) / 100
  const k = (kg * f.k_pct) / 100
  const total = n + p + k
  return { kg, cost, n, p, k, costPerNutrient: cost !== null && total > 0 ? cost / total : null }
}

export function progressPct(applied: number, target: number | null | undefined): number | null {
  if (!has(target) || target <= 0) return null
  return (applied / target) * 100
}

export type ProgressState = 'low' | 'met' | 'over'

export function progressState(pct: number): ProgressState {
  if (pct > 150) return 'over'
  if (pct >= 100) return 'met'
  return 'low'
}
