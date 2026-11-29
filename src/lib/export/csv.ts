import type { Sheet } from './sheets'

const cell = (v: string | number | null, numeric: boolean): string => {
  if (v === null || v === undefined) return ''
  let s = String(v)
  // Formula-injection guard: text cells that a spreadsheet would evaluate get a leading apostrophe.
  if (!numeric && typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** UTF-8 (BOM), RFC 4180 quoting, CRLF line endings. */
export function toCsv(sheet: Sheet): string {
  const lines = [sheet.columns.map((c) => cell(c.header, false)).join(',')]
  for (const row of sheet.rows) {
    lines.push(sheet.columns.map((c) => cell(row[c.key] ?? null, typeof row[c.key] === 'number')).join(','))
  }
  return '﻿' + lines.join('\r\n') + '\r\n'
}
