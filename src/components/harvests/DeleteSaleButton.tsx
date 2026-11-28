'use client'

import { useState, useTransition } from 'react'
import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n/client'
import { deleteSale } from '@/app/(app)/harvests/[id]/sale-actions'

export function DeleteSaleButton({ harvestId }: { harvestId: string }) {
  const t = useT()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function onClick() {
    if (!window.confirm(t('Delete this sale? The harvest will become unsold.'))) return
    start(async () => {
      const res = await deleteSale(harvestId)
      if (res && !res.ok) setError(res.error)
    })
  }

  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" disabled={pending} onClick={onClick} className="h-11 w-full text-destructive">
        {pending ? t('Deleting...') : t('Delete sale')}
      </Button>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
