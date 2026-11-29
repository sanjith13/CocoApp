import { ingestAgmarknet } from '@/lib/agmarknet/ingest'

// Up to 4 commodities x 4 pages with retries; 300s is the Vercel Hobby maximum with Fluid compute.
export const maxDuration = 300

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response('Unauthorized', { status: 401 })
  }
  return Response.json(await ingestAgmarknet())
}
