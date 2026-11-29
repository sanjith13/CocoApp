import { T } from '@/lib/i18n/client'
import { Card } from '@/components/ui/card'
import { yearReportUrl } from '@/lib/export/urls'
import { CopyPrompt } from './CopyPrompt'

export function YearDownloads({ year, farm, prompt }: { year: number; farm: string | null; prompt: string }) {
  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-medium">
          <T>Year report</T> {year}
        </h2>
        <span className="text-sm">
          <T>Download:</T>{' '}
          <a href={yearReportUrl({ year, farm, format: 'xlsx' })} download className="underline">
            Excel
          </a>
          {' · '}
          <a href={yearReportUrl({ year, farm, format: 'pdf' })} download className="underline">
            PDF
          </a>
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        <T>Attach the Excel file to Gemini and paste the prompt for a yearly analysis.</T>
      </p>
      <CopyPrompt prompt={prompt} />
    </Card>
  )
}
