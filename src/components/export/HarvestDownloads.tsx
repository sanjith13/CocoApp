import { T } from '@/lib/i18n/client'
import { harvestsExportUrl } from '@/lib/export/urls'

type Props = {
  year: number
  years: number[]
  farm: string | null
  farms: { id: string; name: string }[]
  unsold: boolean
}

export function HarvestDownloads({ year, years, farm, farms, unsold }: Props) {
  const sel = 'h-9 rounded-md border bg-background px-2 text-sm'
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <form method="get" className="flex flex-wrap items-center gap-2">
        {unsold && <input type="hidden" name="unsold" value="1" />}
        <label className="text-sm">
          <span className="sr-only"><T>Year</T></span>
          <select name="year" defaultValue={year} className={sel}>
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="sr-only"><T>Farm</T></span>
          <select name="farm" defaultValue={farm ?? 'all'} className={sel}>
            <option value="all"><T>All farms</T></option>
            {farms.map((f) => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))}
          </select>
        </label>
        <button type="submit" className="h-9 rounded-md border px-3 text-sm"><T>Apply</T></button>
      </form>
      <p className="text-sm">
        <T>Download</T> {year}:{' '}
        <a href={harvestsExportUrl({ year, farm, unsold, format: 'csv' })} download className="underline">CSV</a>
        {' · '}
        <a href={harvestsExportUrl({ year, farm, unsold, format: 'xlsx' })} download className="underline">Excel</a>
      </p>
    </div>
  )
}
