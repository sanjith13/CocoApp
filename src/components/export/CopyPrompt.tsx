'use client'

import { useRef, useState } from 'react'
import { useT } from '@/lib/i18n/client'

export function CopyPrompt({ prompt }: { prompt: string }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  const [manual, setManual] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt)
      setCopied(true)
      setManual(false)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setManual(true)
      setTimeout(() => area.current?.select(), 0)
    }
  }

  return (
    <div className="space-y-2">
      <button type="button" onClick={copy} className="inline-flex h-11 items-center rounded-lg border px-4 text-sm">
        {copied ? t('Copied') : t('Copy Gemini prompt')}
      </button>
      {manual && (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">{t('Copy not available. Select and copy the text below.')}</p>
          <textarea ref={area} readOnly value={prompt} rows={8} className="w-full rounded-md border p-2 text-xs" onFocus={(e) => e.currentTarget.select()} />
        </div>
      )}
    </div>
  )
}
