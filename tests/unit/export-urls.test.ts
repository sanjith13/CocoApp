import { harvestsExportUrl, yearReportUrl } from '@/lib/export/urls'

describe('export urls', () => {
  it('builds year report links', () => {
    expect(yearReportUrl({ year: 2025, farm: null, format: 'pdf' })).toBe('/api/export/year?year=2025&farm=all&format=pdf')
    expect(yearReportUrl({ year: 2025, farm: 'abc', format: 'xlsx' })).toBe('/api/export/year?year=2025&farm=abc&format=xlsx')
  })
  it('builds harvest links with year range and unsold', () => {
    expect(harvestsExportUrl({ year: 2024, farm: null, unsold: true, format: 'csv' })).toBe(
      '/api/export/harvests?from=2024-01-01&to=2024-12-31&farm=all&format=csv&unsold=1',
    )
    expect(harvestsExportUrl({ year: 2024, farm: 'f1', unsold: false, format: 'xlsx' })).not.toContain('unsold')
  })
})
