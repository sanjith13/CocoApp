'use client'

import { useActionState, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { billableNuts } from '@/lib/domain/harvest'
import { T, useT } from '@/lib/i18n/client'
import { SaleFields, type SaleSuggestions } from './SaleFields'
import { MarketRateFields } from './MarketRateFields'
import type { HarvestActionResult } from '@/app/(app)/harvests/actions'

export type FarmOption = { id: string; name: string; lastMethod: 'mudi' | 'ton' | null }

export type HarvestInitial = {
  id: string
  farm_id: string
  harvest_date: string
  method: 'mudi' | 'ton'
  large_mudi: number
  large_loose: number
  small_mudi: number
  small_loose: number
  weight_ton: number | null
  notes: string | null
  linked_market_name: string | null
  linked_market_rate: number | null
}

type Props = {
  action: (prev: HarvestActionResult | null, form: FormData) => Promise<HarvestActionResult>
  farms: FarmOption[]
  today: string
  marketNames: string[]
  lastMarket: string
  suggestions: SaleSuggestions
  initial?: HarvestInitial
  submitLabel: string
}

const LAST_FARM_KEY = 'coco.lastFarm'

function FieldError({ errors }: { errors?: string[] }) {
  return errors?.length ? <p className="text-sm text-destructive">{errors[0]}</p> : null
}

function readLastFarm(): string | null {
  try {
    return localStorage.getItem(LAST_FARM_KEY)
  } catch {
    return null
  }
}

const noopSubscribe = () => () => {}

function writeLastFarm(id: string) {
  try {
    localStorage.setItem(LAST_FARM_KEY, id)
  } catch {
    // storage unavailable (private mode); the default just will not persist
  }
}

/** Zero shows as an empty box with a "0" placeholder. */
const toStr = (n: number | null | undefined) => (n ? String(n) : '')

/** Blank or invalid reads as 0 (the server applies the same default). */
const num = (s: string) => (Number.isFinite(Number(s)) ? Number(s) : 0)

type GradeRowProps = {
  label: string
  mudiName: string
  looseName: string
  mudi: string
  onMudi: (v: string) => void
  loose: string
  onLoose: (v: string) => void
  errors: Record<string, string[]>
}

function GradeRow({ label, mudiName, looseName, mudi, onMudi, loose, onLoose, errors }: GradeRowProps) {
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium">{label}</p>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor={mudiName} className="text-xs text-muted-foreground">
            <T>Mudi</T>
          </Label>
          <Input
            id={mudiName}
            name={mudiName}
            type="number"
            inputMode="decimal"
            step={0.5}
            min={0}
            autoComplete="off"
            placeholder="0"
            value={mudi}
            onChange={(e) => onMudi(e.target.value)}
            className="h-14 text-center text-2xl font-semibold"
          />
          <FieldError errors={errors[mudiName]} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={looseName} className="text-xs text-muted-foreground">
            <T>Loose nuts</T>
          </Label>
          <Input
            id={looseName}
            name={looseName}
            type="number"
            inputMode="numeric"
            step={1}
            min={0}
            max={199}
            autoComplete="off"
            placeholder="0"
            value={loose}
            onChange={(e) => onLoose(e.target.value)}
            className="h-14 text-center text-2xl font-semibold"
          />
          <FieldError errors={errors[looseName]} />
        </div>
      </div>
    </div>
  )
}

export function HarvestForm({ action, farms, today, marketNames, lastMarket, suggestions, initial, submitLabel }: Props) {
  const t = useT()
  const [state, formAction, pending] = useActionState(action, null)
  const fe = state && !state.ok ? (state.fieldErrors ?? {}) : {}

  // Last-used farm from localStorage: null on the server and during hydration, then the stored id.
  const storedFarm = useSyncExternalStore(noopSubscribe, readLastFarm, () => null)
  const [farmOverride, setFarmOverride] = useState<string | null>(null)
  const defaultFarm = !initial ? farms.find((f) => f.id === storedFarm) : undefined
  const farmId = farmOverride ?? initial?.farm_id ?? defaultFarm?.id ?? farms[0]?.id ?? ''
  const farmLastMethod = farms.find((f) => f.id === farmId)?.lastMethod ?? null
  const [methodOverride, setMethod] = useState<'mudi' | 'ton' | null>(null)
  const method: 'mudi' | 'ton' = methodOverride ?? initial?.method ?? farmLastMethod ?? 'mudi'
  const [date, setDate] = useState(initial?.harvest_date ?? today)
  const [largeMudi, setLargeMudi] = useState(toStr(initial?.large_mudi))
  const [largeLoose, setLargeLoose] = useState(toStr(initial?.large_loose))
  const [smallMudi, setSmallMudi] = useState(toStr(initial?.small_mudi))
  const [smallLoose, setSmallLoose] = useState(toStr(initial?.small_loose))
  const [ton, setTon] = useState(initial?.weight_ton != null ? String(initial.weight_ton) : '')
  const [sold, setSold] = useState(false)
  const [notes, setNotes] = useState(initial?.notes ?? '')

  function pickFarm(id: string) {
    setFarmOverride(id)
    if (!initial) setMethod(null) // fall back to the picked farm's last-used method
  }

  const nuts = billableNuts({
    largeMudi: num(largeMudi),
    largeLoose: num(largeLoose),
    smallMudi: num(smallMudi),
    smallLoose: num(smallLoose),
  })
  const tons = num(ton)
  const saleQty = method === 'mudi' ? (nuts > 0 ? nuts : null) : tons > 0 ? tons : null

  if (farms.length === 0) {
    return (
      <p className="text-muted-foreground">
        <T>Add a farm first, then log harvests.</T>
      </p>
    )
  }

  return (
    <form action={formAction} noValidate onSubmit={() => writeLastFarm(farmId)} className="space-y-3">
      {initial && <input type="hidden" name="id" value={initial.id} />}

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="farm_id">
            <T>Farm</T>
          </Label>
          <select
            id="farm_id"
            name="farm_id"
            value={farmId}
            onChange={(e) => pickFarm(e.target.value)}
            className="h-11 w-full rounded-lg border border-input bg-background px-3 text-base"
          >
            {farms.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <FieldError errors={fe.farm_id} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="harvest_date">
            <T>Date</T>
          </Label>
          <Input
            id="harvest_date"
            name="harvest_date"
            type="date"
            value={date}
            max={today}
            onChange={(e) => setDate(e.target.value)}
            className="h-11"
          />
        </div>
      </div>
      <FieldError errors={fe.harvest_date} />

      <div role="radiogroup" aria-label={t('Harvest method')} className="grid grid-cols-2 gap-2">
        {(['mudi', 'ton'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={method === m}
            onClick={() => setMethod(m)}
            className={`h-11 rounded-lg border text-base font-medium ${
              method === m ? 'border-primary bg-primary text-primary-foreground' : 'bg-background'
            }`}
          >
            {m === 'mudi' ? t('Mudi (whole nuts)') : t('Ton (dehusked)')}
          </button>
        ))}
      </div>
      <input type="hidden" name="method" value={method} />

      {method === 'mudi' ? (
        <div className="space-y-3">
          <GradeRow
            label={t('Large')}
            mudiName="large_mudi"
            looseName="large_loose"
            mudi={largeMudi}
            onMudi={setLargeMudi}
            loose={largeLoose}
            onLoose={setLargeLoose}
            errors={fe}
          />
          <GradeRow
            label={t('Small')}
            mudiName="small_mudi"
            looseName="small_loose"
            mudi={smallMudi}
            onMudi={setSmallMudi}
            loose={smallLoose}
            onLoose={setSmallLoose}
            errors={fe}
          />
          {nuts > 0 && (
            <p className="text-lg font-semibold" aria-live="polite">
              {`= ${nuts.toLocaleString('en-IN')} ${t('billable nuts')}`}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            <T>Large: 1 mudi = 200 nuts. Small: 1 mudi = 100 nuts, 2 loose = 1 nut.</T>
          </p>
        </div>
      ) : (
        <div className="space-y-1">
          <Label htmlFor="weight_ton">
            <T>Weight (tons)</T>
          </Label>
          <Input
            id="weight_ton"
            name="weight_ton"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.000"
            value={ton}
            onChange={(e) => setTon(e.target.value)}
            className="h-16 text-center text-3xl font-semibold"
          />
          <FieldError errors={fe.weight_ton} />
        </div>
      )}

      {initial ? (
        <p className="rounded-lg border p-3 text-sm text-muted-foreground">
          <T>Sale is managed on the harvest page.</T>{' '}
          <Link href={`/harvests/${initial.id}`} className="underline">
            <T>Open harvest page</T>
          </Link>
        </p>
      ) : (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-base font-medium">
            <input
              type="checkbox"
              name="sold_today"
              checked={sold}
              onChange={(e) => setSold(e.target.checked)}
              className="size-5"
            />
            <T>Sold today</T>
          </label>
          {/* Unmounted when unchecked so no sale_* field is submitted. */}
          {sold && (
            <SaleFields
              method={method}
              qty={saleQty}
              defaults={{ sale_date: date }}
              minDate={date}
              suggestions={suggestions}
              fieldErrors={fe}
            />
          )}
        </div>
      )}

      <MarketRateFields
        method={method}
        markets={marketNames}
        defaults={{
          market_name: initial ? initial.linked_market_name : lastMarket,
          market_rate: initial?.linked_market_rate,
        }}
        fieldErrors={fe}
      />

      <div className="space-y-1">
        <Label htmlFor="notes">
          <T>Notes (optional)</T>
        </Label>
        <Input id="notes" name="notes" value={notes} onChange={(e) => setNotes(e.target.value)} className="h-11" />
      </div>

      {state && !state.ok && <p className="text-sm text-destructive">{state.error}</p>}
      {state?.ok && state.warning && <p className="text-sm text-amber-700">{state.warning}</p>}
      <Button type="submit" disabled={pending} className="h-12 w-full">
        {pending ? t('Saving...') : t(submitLabel)}
      </Button>
    </form>
  )
}
