import { describe, it, expect } from 'vitest'
import { todayIST } from '@/lib/domain/dates'
import { billableNuts, previewSale } from '@/lib/domain/harvest'
import { formatINR, formatPct } from '@/lib/domain/format'
import { isPublicPath } from '@/lib/supabase/middleware'

describe('domain helpers', () => {
  it('todayIST rolls over at IST midnight', () => {
    expect(todayIST(new Date('2026-11-20T20:00:00Z'))).toBe('2026-11-21')
    expect(todayIST(new Date('2026-11-21T10:00:00Z'))).toBe('2026-11-21')
  })
  it('billableNuts', () => {
    expect(billableNuts({ largeMudi: 80, largeLoose: 15, smallMudi: 10, smallLoose: 0 })).toBe(17015)
    expect(billableNuts({ largeMudi: 0, largeLoose: 0, smallMudi: 0.5, smallLoose: 15 })).toBe(57)
  })
  it('previewSale', () => {
    expect(previewSale('mudi', 17015, 15, 500)).toEqual({ gross: 255225, net: 254725 })
    expect(previewSale('ton', 2.5, 28000, 0)).toEqual({ gross: 70000, net: 70000 })
    expect(previewSale('mudi', 100, null, 0)).toBeNull()
  })
  it('formatters', () => {
    expect(formatPct(null)).toBe('—')
    expect(formatPct(10)).toBe('▲ 10.0%')
    expect(formatPct(-10)).toBe('▼ 10.0%')
    expect(formatINR(null)).toBe('—')
    expect(formatINR(70000)).toBe('₹70,000')
  })
  it('isPublicPath', () => {
    expect(isPublicPath('/login')).toBe(true)
    expect(isPublicPath('/signup')).toBe(true)
    expect(isPublicPath('/auth/callback')).toBe(true)
    expect(isPublicPath('/api/cron/weather')).toBe(true)
    expect(isPublicPath('/_next/static/x.js')).toBe(true)
    expect(isPublicPath('/dashboard')).toBe(false)
  })
})
