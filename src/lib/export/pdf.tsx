import path from 'node:path'
import { Document, Page, Text, View, StyleSheet, Font, renderToBuffer } from '@react-pdf/renderer'
import type { Sheet, Cell } from './sheets'

const TAMIL = /[\u0B80-\u0BFF\u200C\u200D\u20B9]/
const MAX_ROWS = 200
const WIDE_COLS = 7

Font.register({
  family: 'NotoSansTamil',
  src: path.join(process.cwd(), 'node_modules/@fontsource/noto-sans-tamil/files/noto-sans-tamil-tamil-400-normal.woff'),
})
Font.registerHyphenationCallback((w) => [w])

const s = StyleSheet.create({
  page: { padding: 28, fontSize: 8, fontFamily: 'Helvetica' },
  title: { fontSize: 18, marginBottom: 2 },
  sub: { fontSize: 10, color: '#555', marginBottom: 12 },
  h2: { fontSize: 12, marginTop: 14, marginBottom: 4 },
  head: { flexDirection: 'row', backgroundColor: '#e8efe6', borderBottom: '1pt solid #999' },
  row: { flexDirection: 'row', borderBottom: '0.5pt solid #ddd' },
  cell: { flex: 1, padding: 2 },
  num: { textAlign: 'right' },
  note: { marginTop: 3, color: '#666', fontSize: 8 },
  p: { marginBottom: 3 },
})

const fmt = (v: Cell | undefined, type: string): string => plainDigits(fmtRaw(v, type))
const fmtRaw = (v: Cell | undefined, type: string): string => {
  if (v === null || v === undefined || v === '') return ''
  if (type === 'number' && typeof v === 'number') return v.toLocaleString('en-IN', { maximumFractionDigits: 2 })
  return String(v)
}

const isTamilChar = (ch: string) => TAMIL.test(ch)

/** Helvetica has no subscript digits (U+2080-2089); use normal digits. */
export const plainDigits = (t: string): string => t.replace(/[\u2080-\u2089]/g, (c) => String(c.charCodeAt(0) - 0x2080))

/** Split text into Tamil / non-Tamil runs; whitespace joins the preceding run (or the next, if leading). */
export function splitScriptRuns(text: string): { text: string; tamil: boolean }[] {
  const runs: { text: string; tamil: boolean }[] = []
  let pendingSpace = ''
  for (const ch of text) {
    if (/\s/.test(ch)) {
      if (runs.length) runs[runs.length - 1].text += ch
      else pendingSpace += ch
      continue
    }
    const tamil = isTamilChar(ch)
    const last = runs[runs.length - 1]
    if (last && last.tamil === tamil) last.text += ch
    else runs.push({ text: pendingSpace + ch, tamil })
    pendingSpace = ''
  }
  if (pendingSpace) runs.push({ text: pendingSpace, tamil: false })
  return runs
}

/** Text runs exactly as rendered in the PDF (subscripts normalised, scripts split). */
export const pdfTextRuns = (raw: string) => splitScriptRuns(plainDigits(raw))

export function capRows<T>(rows: T[], max: number): { rows: T[]; more: number } {
  return { rows: rows.slice(0, max), more: Math.max(0, rows.length - max) }
}

/** Children for a <Text>: plain string unless it has Tamil, then nested runs with the right font each. */
function runs(raw: string) {
  const v = plainDigits(raw)
  if (!TAMIL.test(v)) return v
  return pdfTextRuns(raw).map((r, i) => (
    <Text key={i} style={{ fontFamily: r.tamil ? 'NotoSansTamil' : 'Helvetica' }}>{r.text}</Text>
  ))
}

function Txt({ v, right }: { v: string; right?: boolean }) {
  return <Text style={[s.cell, right ? s.num : {}]}>{runs(v)}</Text>
}

function SheetTable({ sheet }: { sheet: Sheet }) {
  const { rows, more } = capRows(sheet.rows, MAX_ROWS)
  return (
    <View>
      <Text style={s.h2}>{sheet.name}</Text>
      <View style={s.head} fixed>
        {sheet.columns.map((c) => <Txt key={c.key} v={c.header} right={c.type === 'number'} />)}
      </View>
      {rows.map((r, i) => (
        <View key={i} style={s.row} wrap={false}>
          {sheet.columns.map((c) => <Txt key={c.key} v={fmt(r[c.key], c.type)} right={c.type === 'number'} />)}
        </View>
      ))}
      {rows.length === 0 && <Text style={s.note}>No data</Text>}
      {more > 0 && <Text style={s.note}>… {more} more rows — see the Excel file</Text>}
    </View>
  )
}

function ReadMe({ sheet }: { sheet: Sheet }) {
  return (
    <View>
      <Text style={s.h2}>{sheet.name}</Text>
      {sheet.rows.map((r, i) => {
        const t = sheet.columns.map((c) => fmt(r[c.key], c.type)).filter(Boolean).join(': ')
        return <Text key={i} style={s.p}>{runs(t)}</Text>
      })}
    </View>
  )
}

export async function yearReportPdf(
  sheets: Sheet[],
  meta: { farmLabel: string; year: number; generatedAt: string },
): Promise<Buffer> {
  const summary = sheets.find((x) => x.name === 'Summary')
  const readMe = sheets.find((x) => x.name === 'Read me')
  const wide = (x: Sheet) => (x.columns.length >= WIDE_COLS ? 'landscape' : 'portrait')
  const rest = sheets.filter((x) => x !== summary && x !== readMe)
  const doc = (
    <Document title={`CocoApp ${meta.year}`}>
      <Page size="A4" orientation={summary ? wide(summary) : 'portrait'} style={s.page}>
        <Text style={s.title}>CocoApp</Text>
        <Text style={s.sub}>
          {runs(meta.farmLabel)}
          {` — ${meta.year} — generated ${meta.generatedAt}`}
        </Text>
        {summary && <SheetTable sheet={summary} />}
        {readMe && <ReadMe sheet={readMe} />}
      </Page>
      {rest.map((x) => (
        <Page key={x.name} size="A4" orientation={wide(x)} style={s.page}>
          <SheetTable sheet={x} />
        </Page>
      ))}
    </Document>
  )
  return renderToBuffer(doc)
}
