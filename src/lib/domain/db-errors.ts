const MAP: { match: string; field: string; text: string }[] = [
  { match: 'sale date cannot be before the harvest date', field: 'sale_date', text: 'Sale date cannot be before the harvest date' },
  { match: 'harvest date cannot be after the sale date', field: 'harvest_date', text: 'Harvest date cannot be after the sale date' },
  { match: 'delete the sale before changing the method', field: 'method', text: 'Delete the sale before changing the method' },
]

/** Maps the sale/harvest trigger messages to a friendly field error; null for anything else. */
export function dbFieldError(message: string): { field: string; text: string } | null {
  const hit = MAP.find((m) => message.includes(m.match))
  return hit ? { field: hit.field, text: hit.text } : null
}
