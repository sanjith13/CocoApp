import { describe, it, expect } from 'vitest'
import { farmFileSlug, slug } from '@/lib/export/http'

describe('farmFileSlug', () => {
  it('slugs Latin names', () => {
    expect(farmFileSlug({ id: '12345678-aaaa', name: 'Amma Thottam' })).toBe('amma-thottam')
  })
  it('falls back to farm-<id prefix> for non-Latin names', () => {
    expect(slug('தோட்டம்')).toBe('')
    expect(farmFileSlug({ id: 'abcdef12-3456', name: 'தோட்டம்' })).toBe('farm-abcdef12')
  })
})
