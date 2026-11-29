import { describe, it, expect } from 'vitest'
import { yearReportPdf, splitScriptRuns, capRows, plainDigits, pdfTextRuns } from '@/lib/export/pdf'
import type { Sheet } from '@/lib/export/sheets'

const sheets: Sheet[] = [
  { name: 'Summary', columns: [{ key: 'item', header: 'Item', type: 'text' }, { key: 'v', header: 'Value', type: 'number' }], rows: [{ item: 'Revenue', v: 1234.5 }] },
  { name: 'Sales', columns: [{ key: 'buyer', header: 'Buyer', type: 'text' }, { key: 'd', header: 'Date', type: 'date' }, { key: 'amt', header: 'Amt', type: 'number' }],
    rows: Array.from({ length: 250 }, (_, i) => ({ buyer: i % 2 ? 'முருகன் Traders' : 'Raja', d: '2026-01-02', amt: i })) },
  { name: 'Read me', columns: [{ key: 'item', header: 'Item', type: 'text' }, { key: 'detail', header: 'Detail', type: 'text' }], rows: [{ item: 'Year', detail: '2026' }] },
]

describe('yearReportPdf', () => {
  it('renders a PDF with Tamil text and capped rows', async () => {
    const buf = await yearReportPdf(sheets, { farmLabel: 'அம்மா தோட்டம்', year: 2026, generatedAt: '2026-11-29 10:00' })
    expect(Buffer.isBuffer(buf)).toBe(true)
    expect(buf.subarray(0, 4).toString()).toBe('%PDF')
    expect(buf.length).toBeGreaterThan(2000)
  })
})

describe('splitScriptRuns', () => {
  it('splits mixed text', () => {
    expect(splitScriptRuns('முருகன் Traders')).toEqual([{ text: 'முருகன் ', tamil: true }, { text: 'Traders', tamil: false }])
    expect(splitScriptRuns('Murugan முருகன் 2')).toEqual([
      { text: 'Murugan ', tamil: false }, { text: 'முருகன் ', tamil: true }, { text: '2', tamil: false },
    ])
  })
  it('handles pure scripts', () => {
    expect(splitScriptRuns('Raja, 2026 — x')).toEqual([{ text: 'Raja, 2026 — x', tamil: false }])
    expect(splitScriptRuns('அம்மா தோட்டம்')).toEqual([{ text: 'அம்மா தோட்டம்', tamil: true }])
  })
})

describe('capRows', () => {
  it('caps at max and reports the rest', () => {
    const r = capRows(Array.from({ length: 250 }, (_, i) => i), 200)
    expect(r.rows).toHaveLength(200)
    expect(r.more).toBe(50)
    expect(`… ${r.more} more rows — see the Excel file`).toBe('… 50 more rows — see the Excel file')
    expect(capRows([1, 2], 200)).toEqual({ rows: [1, 2], more: 0 })
  })
})

describe('rupee and subscripts', () => {
  it('puts the rupee sign in a Tamil-font run', () => {
    const r = splitScriptRuns('Gross (₹)')
    expect(r.find((x) => x.text.includes('₹'))?.tamil).toBe(true)
    expect(r.map((x) => x.text).join('')).toBe('Gross (₹)')
  })
  it('replaces subscript digits', () => {
    expect(plainDigits('N, P₂O₅ and K₂O ₀₉')).toBe('N, P2O5 and K2O 09')
  })
})

describe('pdfTextRuns', () => {
  it('has no subscript digits in rendered text', () => {
    const out = pdfTextRuns('N, P₂O₅ and K₂O').map((r) => r.text).join('')
    expect(out).toContain('P2O5')
    expect(out).not.toMatch(/[₀-₉]/)
  })
})
