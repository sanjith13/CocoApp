export const yearReportUrl = (p: { year: number; farm: string | null; format: 'xlsx' | 'pdf' }) =>
  `/api/export/year?${new URLSearchParams({ year: String(p.year), farm: p.farm ?? 'all', format: p.format })}`

export const harvestsExportUrl = (p: { year: number; farm: string | null; unsold: boolean; format: 'csv' | 'xlsx' }) => {
  const q = new URLSearchParams({
    from: `${p.year}-01-01`,
    to: `${p.year}-12-31`,
    farm: p.farm ?? 'all',
    format: p.format,
  })
  if (p.unsold) q.set('unsold', '1')
  return `/api/export/harvests?${q}`
}
