'use client'

import { useActionState, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { saveFertilizer } from '@/app/(app)/fertilizer/actions'
import { useT } from '@/lib/i18n/client'

function FieldError({ errors }: { errors?: string[] }) {
  const t = useT()
  return errors?.length ? <p className="text-sm text-destructive">{t(errors[0])}</p> : null
}

export function FertilizerForm() {
  const [state, formAction, pending] = useActionState(saveFertilizer, null)
  const t = useT()
  const [unit, setUnit] = useState<'kg' | 'load'>('kg')
  const fe = state && !state.ok ? (state.fieldErrors ?? {}) : {}
  return (
    <form action={formAction} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="name">{t('Name')}</Label>
          <Input id="name" name="name" className="h-11" />
          <FieldError errors={fe.name} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="name_ta">{t('Tamil name (optional)')}</Label>
          <Input id="name_ta" name="name_ta" className="h-11" />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        {(['n_pct', 'p_pct', 'k_pct'] as const).map((k) => (
          <div key={k} className="space-y-1">
            <Label htmlFor={k}>{k[0].toUpperCase()} %</Label>
            <Input id={k} name={k} inputMode="decimal" autoComplete="off" placeholder="0" className="h-11" />
            <FieldError errors={fe[k]} />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="unit">{t('Sold by')}</Label>
          <select
            id="unit"
            name="unit"
            value={unit}
            onChange={(e) => setUnit(e.target.value as 'kg' | 'load')}
            className="h-11 w-full rounded-lg border border-input bg-background px-3 text-base"
          >
            <option value="kg">{t('kg')}</option>
            <option value="load">{t('load')}</option>
          </select>
        </div>
        {unit === 'load' ? (
          <div className="space-y-1">
            <Label htmlFor="kg_per_load">{t('kg per load')}</Label>
            <Input id="kg_per_load" name="kg_per_load" inputMode="decimal" autoComplete="off" placeholder="2000" className="h-11" />
            <FieldError errors={fe.kg_per_load} />
          </div>
        ) : (
          <input type="hidden" name="kg_per_load" value="" />
        )}
      </div>
      {state && !state.ok && <p className="text-sm text-destructive">{t(state.error)}</p>}
      {state?.ok && <p className="text-sm text-green-700">{t('Fertilizer added.')}</p>}
      <Button type="submit" disabled={pending} className="h-12 w-full">
        {pending ? t('Saving...') : t('Add fertilizer')}
      </Button>
    </form>
  )
}
