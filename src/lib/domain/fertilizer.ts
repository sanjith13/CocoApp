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

export type CostRow = {
  fertilizer_name: string
  n_kg: number
  p_kg: number
  k_kg: number
  cost: number | null
}

export type CostSummaryRow = {
  name: string
  nutrientKg: number
  cost: number
  /** Cost over the nutrient kg of rows that have a cost; null when no such row has nutrients. */
  costPerNutrientKg: number | null
}

/** Groups applications by fertilizer, cheapest per nutrient kg first; fertilizers with no ₹/kg go last. */
export function summarizeCost(rows: CostRow[]): CostSummaryRow[] {
  const map = new Map<string, { nutrientKg: number; cost: number; costedKg: number }>()
  for (const r of rows) {
    const kg = r.n_kg + r.p_kg + r.k_kg
    const g = map.get(r.fertilizer_name) ?? { nutrientKg: 0, cost: 0, costedKg: 0 }
    g.nutrientKg += kg
    if (r.cost !== null) {
      g.cost += r.cost
      g.costedKg += kg
    }
    map.set(r.fertilizer_name, g)
  }
  return [...map.entries()]
    .map(([name, g]) => ({
      name,
      nutrientKg: g.nutrientKg,
      cost: round2(g.cost),
      costPerNutrientKg: g.costedKg > 0 ? g.cost / g.costedKg : null,
    }))
    .sort((a, b) => {
      if (a.costPerNutrientKg === null) return b.costPerNutrientKg === null ? a.name.localeCompare(b.name) : 1
      if (b.costPerNutrientKg === null) return -1
      return a.costPerNutrientKg - b.costPerNutrientKg || a.name.localeCompare(b.name)
    })
}
