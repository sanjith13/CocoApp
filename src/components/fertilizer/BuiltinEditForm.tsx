'use client'

import { useActionState, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { updateBuiltinFertilizer } from '@/app/(app)/fertilizer/actions'
import { useT } from '@/lib/i18n/client'

type Props = { id: string; name_ta: string; n_pct: number; p_pct: number; k_pct: number; kg_per_load: number | null }

/** Admin-only inline editor for a built-in fertilizer (the action re-checks admin server side). */
export function BuiltinEditForm({ id, name_ta, n_pct, p_pct, k_pct, kg_per_load }: Props) {
  const [open, setOpen] = useState(false)
  const [state, formAction, pending] = useActionState(updateBuiltinFertilizer, null)
  const t = useT()
  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        {t('Edit')}
      </Button>
    )
  }
  const fe = state && !state.ok ? (state.fieldErrors ?? {}) : {}
  const vals: Array<[string, string, number]> = [
    ['n_pct', 'N %', n_pct],
    ['p_pct', 'P %', p_pct],
    ['k_pct', 'K %', k_pct],
  ]
  if (kg_per_load !== null) vals.push(['kg_per_load', t('kg per load'), kg_per_load])
  return (
    <form action={formAction} className="mt-2 w-full space-y-2">
      <input type="hidden" name="id" value={id} />
      <label className="block space-y-1 text-xs">
        {t('Tamil name (optional)')}
        <Input name="name_ta" defaultValue={name_ta} className="h-10" />
      </label>
      <div className="grid grid-cols-4 gap-2">
        {vals.map(([k, label, v]) => (
          <label key={k} className="space-y-1 text-xs">
            {label}
            <Input name={k} inputMode="decimal" defaultValue={v} className="h-10" />
            {fe[k]?.length ? <span className="text-destructive">{t(fe[k][0])}</span> : null}
          </label>
        ))}
      </div>
      {state && !state.ok && <p className="text-sm text-destructive">{t(state.error)}</p>}
      {state?.ok && <p className="text-sm text-green-700">{t('Saved.')}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? t('Saving...') : t('Save changes')}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
          {t('Close')}
        </Button>
      </div>
    </form>
  )
}
