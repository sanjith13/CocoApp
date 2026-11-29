export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export const slug = (name: string | undefined): string => {
  const s = (name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return s
}

/** Filename part for one farm: its name slug, or farm-<first 8 id chars> when the name has no Latin letters/digits. */
export const farmFileSlug = (f: { id: string; name: string | undefined }): string => slug(f.name) || `farm-${f.id.slice(0, 8)}`

export function download(body: BodyInit, contentType: string, filename: string): Response {
  return new Response(body, {
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  })
}

export const text = (status: number, msg: string) =>
  new Response(msg, { status, headers: { 'Cache-Control': 'no-store' } })
