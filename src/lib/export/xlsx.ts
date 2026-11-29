import ExcelJS from 'exceljs'
import type { Sheet } from './sheets'

const WIDTH_MIN = 8
const WIDTH_MAX = 50

/** Typed cells: numbers stay numbers, ISO dates become real dates, header row bold + frozen. */
export async function sheetsToXlsx(sheets: Sheet[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'CocoApp'
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31))
    ws.columns = s.columns.map((c) => ({ header: c.header, key: c.key }))
    const header = ws.getRow(1)
    header.font = { bold: true }
    ws.views = [{ state: 'frozen', ySplit: 1 }]
    for (const r of s.rows) {
      ws.addRow(
        Object.fromEntries(
          s.columns.map((c) => {
            const v = r[c.key] ?? null
            if (c.type === 'date' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return [c.key, new Date(`${v}T00:00:00Z`)]
            return [c.key, v]
          }),
        ),
      )
    }
    s.columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1)
      if (c.type === 'date') col.numFmt = 'yyyy-mm-dd'
      else if (c.type === 'number') col.numFmt = /₹/.test(c.header) ? '#,##0.00' : '#,##0.##'
      let w = c.header.length
      for (const r of s.rows) w = Math.max(w, String(r[c.key] ?? '').length)
      col.width = Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, w + 2))
    })
  }
  return Buffer.from(await wb.xlsx.writeBuffer())
}
