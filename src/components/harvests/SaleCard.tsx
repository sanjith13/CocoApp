import { Card } from '@/components/ui/card'
import { T } from '@/lib/i18n/client'
import { formatINR } from '@/lib/domain/format'

export type SaleCardData = {
  sale_date: string
  sale_rate: number
  unit: 'nuts' | 'ton'
  market_name_sold: string | null
  buyer: string | null
  transport_cost: number
  revenue: number
  net_revenue: number
  expected_at_sale: number | null
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 text-sm">
      <span className="text-muted-foreground">
        <T>{label}</T>
      </span>
      <span className="text-right">{value}</span>
    </div>
  )
}

export function SaleCard({ s }: { s: SaleCardData }) {
  const gain = s.expected_at_sale === null ? null : s.revenue - s.expected_at_sale
  const gainPct = gain !== null && s.expected_at_sale ? (gain / s.expected_at_sale) * 100 : null
  const sign = gain !== null && gain < 0 ? '-' : '+'
  return (
    <Card className="space-y-2 p-4">
      <h2 className="font-semibold">
        <T>Sale</T>
      </h2>
      <Row label="Sale date" value={s.sale_date} />
      <Row label="Rate" value={`${formatINR(s.sale_rate)} / ${s.unit === 'nuts' ? 'nut' : 'ton'}`} />
      <Row label="Market" value={s.market_name_sold || '—'} />
      <Row label="Buyer" value={s.buyer || '—'} />
      <Row label="Transport" value={formatINR(s.transport_cost)} />
      <Row label="Gross" value={formatINR(s.revenue)} />
      <div className="flex justify-between text-base font-semibold">
        <span>
          <T>Net</T>
        </span>
        <span>{formatINR(s.net_revenue)}</span>
      </div>
      {gain === null && (
        <p className="text-sm text-muted-foreground">
          <T>vs market on sale day: no market rate</T>
        </p>
      )}
      {gain !== null && (
        <p className={`text-sm ${gain < 0 ? 'text-destructive' : 'text-green-700'}`}>
          <T>vs market on sale day:</T> {sign}
          {formatINR(Math.abs(gain))}
          {gainPct !== null && ` (${sign}${Math.abs(gainPct).toFixed(1)}%)`}
        </p>
      )}
    </Card>
  )
}
