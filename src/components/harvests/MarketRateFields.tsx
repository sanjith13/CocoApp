'use client'

import { useId, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { T, useT } from '@/lib/i18n/client'

export type MarketRateDefaults = { market_name?: string | null; market_rate?: string | number | null }

type Props = {
  method: 'mudi' | 'ton'
  markets: string[]
  defaults?: MarketRateDefaults
  fieldErrors?: Record<string, string[]>
}

function FieldError({ errors }: { errors?: string[] }) {
  return errors?.length ? <p className="text-sm text-destructive">{errors[0]}</p> : null
}

/** Optional "Today's market rate" (collapsible). Inputs are always named market_name, market_rate; blank writes nothing. */
export function MarketRateFields({ method, markets, defaults, fieldErrors = {} }: Props) {
  const t = useT()
  const uid = useId()
  const list = `${uid}-markets`
  const hasRate = defaults?.market_rate != null && String(defaults.market_rate) !== ''
  // Open when there is a saved rate or an error to show, so nothing is hidden from the user.
  const open = hasRate || Boolean(fieldErrors.market_name?.length || fieldErrors.market_rate?.length)
  const [name, setName] = useState(defaults?.market_name ?? '')
  const [rate, setRate] = useState(defaults?.market_rate == null ? '' : String(defaults.market_rate))

  return (
    <details open={open || undefined} className="rounded-lg border p-3">
      <summary className="cursor-pointer text-sm font-medium">
        <T>Today&apos;s market rate (optional)</T>
      </summary>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor={`${uid}-name`}>
            <T>Market</T>
          </Label>
          <Input
            id={`${uid}-name`}
            name="market_name"
            list={list}
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-11"
          />
          <datalist id={list}>
            {markets.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <FieldError errors={fieldErrors.market_name} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${uid}-rate`}>
            {method === 'mudi' ? t('Market rate (₹/nut)') : t('Market rate (₹/ton)')}
          </Label>
          <Input
            id={`${uid}-rate`}
            name="market_rate"
            inputMode="decimal"
            autoComplete="off"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            className="h-11"
          />
          <FieldError errors={fieldErrors.market_rate} />
        </div>
      </div>
    </details>
  )
}
