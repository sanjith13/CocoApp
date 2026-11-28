'use client'

import { useId, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { previewSale } from '@/lib/domain/harvest'
import { formatINR } from '@/lib/domain/format'
import { T, useT } from '@/lib/i18n/client'

export type SaleDefaults = {
  sale_date?: string
  sale_rate?: string | number | null
  sale_market_name?: string | null
  buyer?: string | null
  transport_cost?: string | number | null
  sale_notes?: string | null
}

export type SaleSuggestions = { markets: string[]; buyers: string[] }

type Props = {
  method: 'mudi' | 'ton'
  /** Billable nuts (mudi) or tons (ton) for the gross/net preview; null when unknown. */
  qty: number | null
  /** Initial values. sale_date also follows changes to defaults.sale_date until the user edits the date. */
  defaults?: SaleDefaults
  suggestions: SaleSuggestions
  fieldErrors?: Record<string, string[]>
  /** Earliest allowed sale date (the harvest date), as a hint for the date picker. */
  minDate?: string
}

function FieldError({ errors }: { errors?: string[] }) {
  return errors?.length ? <p className="text-sm text-destructive">{errors[0]}</p> : null
}

const str = (v: string | number | null | undefined) => (v == null ? '' : String(v))

function parseNum(s: string): number | null {
  if (s.trim() === '') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

/**
 * Sale inputs, always named sale_date, sale_rate, sale_market_name, buyer, transport_cost, sale_notes.
 * Shared by the harvest form (new harvests) and the standalone sale form.
 */
export function SaleFields({ method, qty, defaults, suggestions, fieldErrors = {}, minDate }: Props) {
  const t = useT()
  const uid = useId()
  const marketList = `${uid}-markets`
  const buyerList = `${uid}-buyers`
  const [dateOverride, setDateOverride] = useState<string | null>(null)
  const [rate, setRate] = useState(str(defaults?.sale_rate))
  const [transport, setTransport] = useState(str(defaults?.transport_cost))
  // Controlled, not defaultValue: React resets uncontrolled fields after a failed form action.
  const [market, setMarket] = useState(str(defaults?.sale_market_name))
  const [buyer, setBuyer] = useState(str(defaults?.buyer))
  const [notes, setNotes] = useState(str(defaults?.sale_notes))
  const date = dateOverride ?? defaults?.sale_date ?? ''

  const preview = qty !== null && qty > 0 ? previewSale(method, qty, parseNum(rate), parseNum(transport) ?? 0) : null

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor={`${uid}-date`}>
            <T>Sale date</T>
          </Label>
          <Input
            id={`${uid}-date`}
            name="sale_date"
            type="date"
            value={date}
            min={minDate}
            onChange={(e) => setDateOverride(e.target.value)}
            className="h-11"
          />
          <FieldError errors={fieldErrors.sale_date} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${uid}-rate`}>{method === 'mudi' ? t('Rate (₹/nut)') : t('Rate (₹/ton)')}</Label>
          <Input
            id={`${uid}-rate`}
            name="sale_rate"
            inputMode="decimal"
            autoComplete="off"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            className="h-11"
          />
          <FieldError errors={fieldErrors.sale_rate} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor={`${uid}-market`}>
            <T>Market</T>
          </Label>
          <Input
            id={`${uid}-market`}
            name="sale_market_name"
            list={marketList}
            autoComplete="off"
            value={market}
            onChange={(e) => setMarket(e.target.value)}
            className="h-11"
          />
          <datalist id={marketList}>
            {suggestions.markets.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <FieldError errors={fieldErrors.sale_market_name} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${uid}-buyer`}>
            <T>Buyer</T>
          </Label>
          <Input
            id={`${uid}-buyer`}
            name="buyer"
            list={buyerList}
            autoComplete="off"
            value={buyer}
            onChange={(e) => setBuyer(e.target.value)}
            className="h-11"
          />
          <datalist id={buyerList}>
            {suggestions.buyers.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <FieldError errors={fieldErrors.buyer} />
        </div>
      </div>

      <div className="space-y-1">
        <Label htmlFor={`${uid}-transport`}>
          <T>Transport (₹)</T>
        </Label>
        <Input
          id={`${uid}-transport`}
          name="transport_cost"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={transport}
          onChange={(e) => setTransport(e.target.value)}
          className="h-11 w-40"
        />
        <FieldError errors={fieldErrors.transport_cost} />
      </div>

      <div className="space-y-1">
        <Label htmlFor={`${uid}-notes`}>
          <T>Sale notes (optional)</T>
        </Label>
        <Input
          id={`${uid}-notes`}
          name="sale_notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="h-11"
        />
        <FieldError errors={fieldErrors.sale_notes} />
      </div>

      <p className="text-lg font-semibold" aria-live="polite">
        {preview ? `= ${formatINR(preview.gross)} ${t('gross')} · ${formatINR(preview.net)} ${t('net')}` : ''}
      </p>
    </div>
  )
}
