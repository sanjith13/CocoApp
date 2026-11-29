import path from 'node:path'
import { Document, Page, Text, View, StyleSheet, Font, renderToBuffer } from '@react-pdf/renderer'
import type { Sheet, Cell } from './sheets'

const TAMIL = /[஀-௿]/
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

const fmt = (v: Cell | undefined, type: string): string => {
  if (v === null || v === undefined || v === '') return ''
  if (type === 'number' && typeof v === 'number') return v.toLocaleString('en-IN', { maximumFractionDigits: 2 })
  return String(v)
}

const tamilStyle = (v: string) => (TAMIL.test(v) ? { fontFamily: 'NotoSansTamil' } : {})

function Txt({ v, right }: { v: string; right?: boolean }) {
  return <Text style={[s.cell, right ? s.num : {}, tamilStyle(v)]}>{v}</Text>
}

function SheetTable({ sheet }: { sheet: Sheet }) {
  const rows = sheet.rows.slice(0, MAX_ROWS)
  const more = sheet.rows.length - rows.length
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
        return <Text key={i} style={[s.p, tamilStyle(t)]}>{t}</Text>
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
  const rest = sheets.filter((x) => x !== summary && x !== readMe)
  const doc = (
    <Document title={`CocoApp ${meta.year}`}>
      <Page size="A4" orientation="portrait" style={s.page}>
        <Text style={s.title}>CocoApp</Text>
        <Text style={[s.sub, tamilStyle(meta.farmLabel)]}>
          {meta.farmLabel} — {meta.year} — generated {meta.generatedAt}
        </Text>
        {summary && <SheetTable sheet={summary} />}
        {readMe && <ReadMe sheet={readMe} />}
      </Page>
      {rest.map((x) => (
        <Page key={x.name} size="A4" orientation={x.columns.length >= WIDE_COLS ? 'landscape' : 'portrait'} style={s.page}>
          <SheetTable sheet={x} />
        </Page>
      ))}
    </Document>
  )
  return renderToBuffer(doc)
}
