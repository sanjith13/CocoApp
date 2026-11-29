import { describe, it, expect } from 'vitest'
import { yearReportPdf } from '@/lib/export/pdf'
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
