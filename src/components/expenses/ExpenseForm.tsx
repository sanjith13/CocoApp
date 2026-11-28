'use client'

import { useActionState, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { saveExpense, type ExpenseActionResult } from '@/app/(app)/expenses/actions'
import { splitByAcreage, toCents } from '@/lib/domain/money'
import { formatINR } from '@/lib/domain/format'
import { EXPENSE_CATEGORIES } from '@/lib/validation/expense'
import { T, useT } from '@/lib/i18n/client'

type Option = { id: string; name: string; acreage: number }
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

function FieldError({ errors }: { errors?: string[] }) {
  return errors?.length ? <p className="text-sm text-destructive">{errors[0]}</p> : null
}

export function ExpenseForm({ farms, today, categories }: { farms: Option[]; today: string; categories: string[] }) {
  const [amount, setAmount] = useState('')
  const [picked, setPicked] = useState<string[]>(() => (farms[0] ? [farms[0].id] : []))
  // Shares typed by hand; null while the split still follows the acreage default.
  const [manual, setManual] = useState<Record<string, string> | null>(null)
  const [state, formAction, pending] = useActionState(
    async (prev: ExpenseActionResult | null, fd: FormData) => {
      const res = await saveExpense(prev, fd)
      if (res.ok) {
        setAmount('')
        setPicked(farms[0] ? [farms[0].id] : [])
        setManual(null)
      }
      return res
    },
    null,
  )
  const t = useT()
  const fe = state && !state.ok ? (state.fieldErrors ?? {}) : {}
  if (farms.length === 0) return <p className="text-muted-foreground"><T>Add a farm first.</T></p>

  const chosen = farms.filter((f) => picked.includes(f.id))
  const totalNum = Number(amount)
  const total = Number.isFinite(totalNum) && totalNum > 0 ? totalNum : 0
  const auto = Object.fromEntries(splitByAcreage(total, chosen).map((s) => [s.farm_id, s.amount.toFixed(2)]))
  const shares = manual ?? auto
  const shared = chosen.length >= 2
  const sumCents = chosen.reduce((s, f) => s + toCents(Number(shares[f.id]) || 0), 0)
  const balanced = sumCents === toCents(total)

  const toggle = (id: string) => {
    setManual(null)
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  }

  return (
    <form action={formAction} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="date"><T>Date</T></Label>
          <Input id="date" name="date" type="date" defaultValue={today} max={today} className="h-11" />
          <FieldError errors={fe.date} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="amount"><T>Amount (₹)</T></Label>
          <Input
            id="amount"
            name="amount"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value)
              setManual(null)
            }}
            className="h-11"
          />
          <FieldError errors={fe.amount} />
        </div>
      </div>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium"><T>Farms</T></legend>
        <div className="space-y-1">
          {farms.map((f) => (
            <label key={f.id} className="flex min-h-11 items-center gap-2 text-base">
              <input
                type="checkbox"
                name="farm_id"
                value={f.id}
                checked={picked.includes(f.id)}
                onChange={() => toggle(f.id)}
                className="size-5"
              />
              <span>
                {f.name} ({f.acreage} {t('ac')})
              </span>
            </label>
          ))}
        </div>
        <FieldError errors={fe.farm_id} />
      </fieldset>
      {shared && (
        <div className="space-y-2 rounded-lg border p-3">
          <div className="text-sm font-medium"><T>Split (by acreage, editable)</T></div>
          {chosen.map((f) => (
            <div key={f.id} className="flex items-center gap-2">
              <Label htmlFor={`share_${f.id}`} className="flex-1">{f.name}</Label>
              <span className="text-sm">₹</span>
              <Input
                id={`share_${f.id}`}
                name={`share_${f.id}`}
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={shares[f.id] ?? ''}
                onChange={(e) => setManual({ ...shares, [f.id]: e.target.value })}
                className="h-11 w-32"
              />
            </div>
          ))}
          <p className={balanced ? 'text-sm text-primary' : 'text-sm text-destructive'}>
            = {formatINR(sumCents / 100)} {balanced ? '✓' : `✗ (${t('Total')} ${formatINR(total)})`}
          </p>
          <FieldError errors={fe.shares} />
        </div>
      )}
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="category"><T>Category</T></Label>
          <Input id="category" name="category" list="expense-categories" defaultValue="labour" autoComplete="off" className="h-11" />
          <datalist id="expense-categories">
            {[...new Set([...EXPENSE_CATEGORIES, ...categories])].map((c) => (
              <option key={c} value={c} label={t(cap(c))} />
            ))}
          </datalist>
          <p className="text-xs text-muted-foreground"><T>Pick one or type a new category.</T></p>
          <FieldError errors={fe.category} />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="notes"><T>Notes (optional)</T></Label>
        <Input id="notes" name="notes" className="h-11" />
      </div>
      {state && !state.ok && <p className="text-sm text-destructive">{state.error}</p>}
      {state?.ok && <p className="text-sm text-primary"><T>Expense saved.</T></p>}
      <Button type="submit" disabled={pending || (shared && !balanced)} className="h-12 w-full">
        {pending ? t('Saving...') : t('Save expense')}
      </Button>
    </form>
  )
}
