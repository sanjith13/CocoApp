import { toCsv } from '@/lib/export/csv'
import type { Sheet } from '@/lib/export/sheets'

const sheet = (rows: Sheet['rows']): Sheet => ({
  name: 'T',
  columns: [
    { key: 'a', header: 'Name', type: 'text' },
    { key: 'b', header: 'Qty (nuts)', type: 'number' },
    { key: 'c', header: 'Date', type: 'date' },
  ],
  rows,
})

describe('toCsv', () => {
  it('starts with a BOM, uses CRLF and header labels', () => {
    const out = toCsv(sheet([{ a: 'x', b: 1.5, c: '2026-01-02' }]))
    expect(out.charCodeAt(0)).toBe(0xfeff)
    expect(out.slice(1)).toBe('Name,Qty (nuts),Date\r\nx,1.5,2026-01-02\r\n')
  })

  it('quotes commas, quotes and newlines per RFC 4180', () => {
    const out = toCsv(sheet([{ a: 'a,b "c"\nd', b: null, c: null }]))
    expect(out).toContain('"a,b ""c""\nd",,\r\n')
  })

  it('prefixes formula-injection text with an apostrophe but not numbers', () => {
    const out = toCsv(
      sheet([
        { a: '=SUM(A1)', b: -5, c: null },
        { a: '+1', b: 0, c: null },
        { a: '-x', b: 0, c: null },
        { a: '@cmd', b: 0, c: null },
        { a: '\tx', b: 0, c: null },
        { a: '\rx', b: 0, c: null },
      ]),
    )
    expect(out).toContain("'=SUM(A1),-5,")
    expect(out).toContain("'+1,")
    expect(out).toContain("'-x,")
    expect(out).toContain("'@cmd,")
    expect(out).toContain("'\tx,")
    expect(out).toContain(`"'\rx",`)
  })

  it('keeps Tamil and rupee text intact', () => {
    expect(toCsv(sheet([{ a: 'தென்னை ₹', b: 1, c: null }]))).toContain('தென்னை ₹')
  })

  it('writes headers only for an empty sheet', () => {
    expect(toCsv(sheet([])).slice(1)).toBe('Name,Qty (nuts),Date\r\n')
  })
})
