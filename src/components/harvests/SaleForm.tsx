'use client'

import { useActionState, useState } from 'react'
import { Button } from '@/components/ui/button'
import { T, useT } from '@/lib/i18n/client'
import { SaleFields, type SaleDefaults, type SaleSuggestions } from './SaleFields'
import { MarketRateFields, type MarketRateDefaults } from './MarketRateFields'
import { saveSale } from '@/app/(app)/harvests/[id]/sale-actions'

type Props = {
  harvestId: string
  method: 'mudi' | 'ton'
  qty: number | null
  minDate: string
  defaults: SaleDefaults
  marketDefaults?: MarketRateDefaults
  suggestions: SaleSuggestions
  /** Opens the form; "Record sale" or "Edit sale". */
  triggerLabel: string
}

/** Collapsed button that opens the sale form (record or edit). */
export function SaleForm({ harvestId, method, qty, minDate, defaults, marketDefaults, suggestions, triggerLabel }: Props) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [state, formAction, pending] = useActionState(saveSale, null)
  const fe = state && !state.ok ? (state.fieldErrors ?? {}) : {}

  if (!open && !state) {
    return (
      <Button type="button" onClick={() => setOpen(true)} className="h-11 w-full">
        {t(triggerLabel)}
      </Button>
    )
  }

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="harvest_id" value={harvestId} />
      <SaleFields method={method} qty={qty} defaults={defaults} suggestions={suggestions} fieldErrors={fe} minDate={minDate} />
      <MarketRateFields method={method} markets={suggestions.markets} defaults={marketDefaults} fieldErrors={fe} />
      {state && !state.ok && !Object.keys(fe).length && <p className="text-sm text-destructive">{state.error}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending} className="h-11 flex-1">
          {pending ? t('Saving...') : t('Save sale')}
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)} className="h-11">
          <T>Cancel</T>
        </Button>
      </div>
    </form>
  )
}
