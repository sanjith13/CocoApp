'use client'

import { useActionState, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { saveApplication } from '@/app/(app)/fertilizer/actions'
import { previewApplication, type FertilizerUnit } from '@/lib/domain/fertilizer'
import { useLang, useT } from '@/lib/i18n/client'

type Option = { id: string; name: string }
export type FertilizerOption = {
  id: string
  name: string
  name_ta: string | null
  unit: FertilizerUnit
  kg_per_load: number | null
  n_pct: number
  p_pct: number
  k_pct: number
}
const selectCls = 'h-11 w-full rounded-lg border border-input bg-background px-3 text-base'

function FieldError({ errors }: { errors?: string[] }) {
  const t = useT()
  return errors?.length ? <p className="text-sm text-destructive">{t(errors[0])}</p> : null
}

const numOrNull = (v: string) => {
  const n = Number(v)
  return v.trim() === '' || !Number.isFinite(n) ? null : n
}
const fmt = (n: number, d = 2) => Number(n.toFixed(d)).toString()

export function ApplicationForm({
  farms,
  fertilizers,
  today,
}: {
  farms: Option[]
  fertilizers: FertilizerOption[]
  today: string
}) {
  const [state, formAction, pending] = useActionState(saveApplication, null)
  const t = useT()
  const lang = useLang()
  const [fertId, setFertId] = useState(fertilizers[0]?.id ?? '')
  const [qty, setQty] = useState('')
  const [loads, setLoads] = useState('')
  const [price, setPrice] = useState('')
  const [cost, setCost] = useState('')
  const fe = state && !state.ok ? (state.fieldErrors ?? {}) : {}
  if (farms.length === 0) return <p className="text-muted-foreground">{t('Add a farm first.')}</p>
  const fert = fertilizers.find((f) => f.id === fertId)
  const unit: FertilizerUnit = fert?.unit ?? 'kg'
  const preview = fert
    ? previewApplication(fert, {
        quantity_kg: numOrNull(qty),
        loads: numOrNull(loads),
        price_per_load: numOrNull(price),
        cost: numOrNull(cost),
      })
    : null
  return (
    <form action={formAction} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="farm_id">{t('Farm')}</Label>
          <select id="farm_id" name="farm_id" className={selectCls}>
            {farms.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <FieldError errors={fe.farm_id} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="date">{t('Date')}</Label>
          <Input id="date" name="date" type="date" defaultValue={today} max={today} className="h-11" />
          <FieldError errors={fe.date} />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="fertilizer_id">{t('Fertilizer')}</Label>
        <select
          id="fertilizer_id"
          name="fertilizer_id"
          className={selectCls}
          value={fertId}
          onChange={(e) => setFertId(e.target.value)}
        >
          {fertilizers.map((f) => (
            <option key={f.id} value={f.id}>
              {lang === 'ta' && f.name_ta ? f.name_ta : f.name}
            </option>
          ))}
        </select>
        <FieldError errors={fe.fertilizer_id} />
      </div>
      <input type="hidden" name="unit" value={unit} />
      {unit === 'load' ? (
        <>
          <input type="hidden" name="quantity_kg" value="" />
          <input type="hidden" name="cost" value="" />
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="loads">{t('Loads')}</Label>
              <Input id="loads" name="loads" inputMode="decimal" autoComplete="off" value={loads} onChange={(e) => setLoads(e.target.value)} className="h-11" />
              <FieldError errors={fe.loads} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="price_per_load">{t('Price per load (₹)')}</Label>
              <Input id="price_per_load" name="price_per_load" inputMode="decimal" autoComplete="off" value={price} onChange={(e) => setPrice(e.target.value)} className="h-11" />
              <FieldError errors={fe.price_per_load} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{t('Creates a fertilizer expense automatically')}</p>
          {fert?.kg_per_load ? (
            <p className="text-xs text-muted-foreground">
              1 {t('load')} = {fert.kg_per_load} kg
            </p>
          ) : null}
        </>
      ) : (
        <>
          <input type="hidden" name="loads" value="" />
          <input type="hidden" name="price_per_load" value="" />
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="quantity_kg">{t('Quantity (kg)')}</Label>
              <Input id="quantity_kg" name="quantity_kg" inputMode="decimal" autoComplete="off" value={qty} onChange={(e) => setQty(e.target.value)} className="h-11" />
              <FieldError errors={fe.quantity_kg} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cost">{t('Cost (₹, optional)')}</Label>
              <Input id="cost" name="cost" inputMode="decimal" autoComplete="off" value={cost} onChange={(e) => setCost(e.target.value)} className="h-11" />
              <FieldError errors={fe.cost} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{t('Creates a fertilizer expense automatically')}</p>
        </>
      )}
      {preview && (
        <div className="rounded-lg border bg-muted/40 p-3 text-sm">
          <div>
            {fmt(preview.kg)} kg · N {fmt(preview.n)} / P {fmt(preview.p)} / K {fmt(preview.k)} kg
          </div>
          {preview.cost !== null && (
            <div className="text-muted-foreground">
              {t('Cost')}: ₹{fmt(preview.cost)}
              {preview.costPerNutrient !== null && (
                <>
                  {' '}
                  · ₹{fmt(preview.costPerNutrient)} {t('per kg of nutrient')}
                </>
              )}
            </div>
          )}
        </div>
      )}
      <div className="space-y-1">
        <Label htmlFor="notes">{t('Notes (optional)')}</Label>
        <Input id="notes" name="notes" className="h-11" />
      </div>
      {state && !state.ok && <p className="text-sm text-destructive">{t(state.error)}</p>}
      {state?.ok && <p className="text-sm text-green-700">{t('Application saved.')}</p>}
      <Button type="submit" disabled={pending} className="h-12 w-full">
        {pending ? t('Saving...') : t('Save application')}
      </Button>
    </form>
  )
}
