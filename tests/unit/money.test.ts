import { moneyYears, parseYear, perUnit, rankFarms, splitByAcreage, toQuarterly, topCategories, type FarmYearRow } from '@/lib/domain/money'

const sum = (xs: { amount: number }[]) => Math.round(xs.reduce((s, x) => s + x.amount * 100, 0)) / 100

describe('splitByAcreage', () => {
  it('splits 10000 over 14 and 10 acres', () => {
    const r = splitByAcreage(10000, [
      { id: 'a', name: 'A', acreage: 14 },
      { id: 'b', name: 'B', acreage: 10 },
    ])
    expect(r).toEqual([
      { farm_id: 'a', amount: 5833.33 },
      { farm_id: 'b', amount: 4166.67 },
    ])
  })
  it('splits equally with remainder to the first farm when acreage is zero', () => {
    const r = splitByAcreage(100, [
      { id: 'a', name: 'A', acreage: 0 },
      { id: 'b', name: 'B', acreage: 0 },
      { id: 'c', name: 'C', acreage: 0 },
    ])
    expect(r.map((x) => x.amount)).toEqual([33.34, 33.33, 33.33])
  })
  it('always sums exactly to the total', () => {
    const cases: [number, number[]][] = [
      [100, [1, 1, 1]],
      [999.99, [3.3, 7.1, 0.4]],
      [0.05, [2, 2, 2]],
      [12345.67, [5, 0, 12.5, 1]],
      [1, [0, 0]],
    ]
    for (const [total, acs] of cases) {
      const r = splitByAcreage(total, acs.map((a, i) => ({ id: 'f' + i, name: 'F' + i, acreage: a })))
      expect(sum(r)).toBe(total)
      expect(r).toHaveLength(acs.length)
    }
  })
  it('gives the remainder to the largest-acreage farm, ties by name', () => {
    const r = splitByAcreage(100, [
      { id: 'z', name: 'Zed', acreage: 1 },
      { id: 'a', name: 'Alpha', acreage: 1 },
      { id: 'c', name: 'Cee', acreage: 1 },
    ])
    expect(r.find((x) => x.farm_id === 'a')!.amount).toBe(33.34)
    expect(sum(r)).toBe(100)
  })
  it('never returns a negative share when rounding overshoots', () => {
    for (const [total, n] of [[0.03, 5], [0.01, 3], [0.02, 7]] as const) {
      const r = splitByAcreage(total, Array.from({ length: n }, (_, i) => ({ id: 'f' + i, name: 'F' + i, acreage: 1 })))
      expect(r.every((x) => x.amount >= 0)).toBe(true)
      expect(sum(r)).toBe(total)
    }
  })
  it('returns [] for no farms', () => {
    expect(splitByAcreage(100, [])).toEqual([])
  })
})

describe('topCategories', () => {
  it('keeps the top 6 and sums the rest as other', () => {
    const rows = Array.from({ length: 8 }, (_, i) => ({ category: 'c' + i, amount: 100 - i }))
    const r = topCategories(rows)
    expect(r).toHaveLength(7)
    expect(r[6]).toEqual({ category: 'other', amount: 94 + 93 })
  })
  it('merges with an existing other and leaves short lists alone', () => {
    const rows = [
      { category: 'a', amount: 50 },
      { category: 'other', amount: 5 },
      { category: 'b', amount: 1 },
    ]
    expect(topCategories(rows, 1)).toEqual([
      { category: 'a', amount: 50 },
      { category: 'other', amount: 6 },
    ])
    expect(topCategories(rows)).toHaveLength(3)
  })
})

describe('toQuarterly', () => {
  it('groups months into quarters', () => {
    const r = toQuarterly([
      { month: '2026-01', revenue: 10, expenses: 4, profit: 6 },
      { month: '2026-03', revenue: 5, expenses: 1, profit: 4 },
      { month: '2026-04', revenue: 7, expenses: 2, profit: 5 },
    ])
    expect(r).toEqual([
      { month: '2026-Q1', revenue: 15, expenses: 5, profit: 10 },
      { month: '2026-Q2', revenue: 7, expenses: 2, profit: 5 },
    ])
  })
})

describe('perUnit', () => {
  it('is null for null or zero denominators', () => {
    expect(perUnit(5, 0)).toBeNull()
    expect(perUnit(5, null)).toBeNull()
    expect(perUnit(10, 4)).toBe(2.5)
  })
})

const row = (o: Partial<FarmYearRow>): FarmYearRow => ({
  farm_id: 'x', farm_name: 'X', acreage: 1, trees: 1, revenue: 0, expenses: 0, profit: 0, nuts: 0, tons: 0, ...o,
})

describe('rankFarms', () => {
  it('sorts descending with null last and ties by name', () => {
    const rows = [
      row({ farm_id: '1', farm_name: 'Zero', acreage: 0, profit: 999 }),
      row({ farm_id: '2', farm_name: 'B', acreage: 2, profit: 20 }),
      row({ farm_id: '3', farm_name: 'A', acreage: 1, profit: 10 }),
      row({ farm_id: '4', farm_name: 'C', acreage: 4, profit: 100 }),
    ]
    const r = rankFarms(rows, 'profit_acre')
    expect(r.map((x) => x.farm_name)).toEqual(['C', 'A', 'B', 'Zero'])
    expect(r[0].value).toBe(25)
    expect(r[3].value).toBeNull()
    expect(r[0].profit_tree).toBe(100)
  })
  it('supports the other keys', () => {
    const rows = [
      row({ farm_name: 'A', trees: 0, revenue: 5, nuts: 50 }),
      row({ farm_name: 'B', trees: 2, revenue: 1, nuts: 10, profit: 4 }),
    ]
    expect(rankFarms(rows, 'profit_tree').map((x) => x.farm_name)).toEqual(['B', 'A'])
    expect(rankFarms(rows, 'revenue_acre')[0].farm_name).toBe('A')
    expect(rankFarms(rows, 'nuts_acre')[0].value).toBe(50)
  })
})

describe('moneyYears / parseYear', () => {
  it('lists distinct years plus current, newest first', () => {
    expect(moneyYears(['2024-03-01', '2024-04-01', '2025-01-01'], 2026)).toEqual([2026, 2025, 2024])
    expect(moneyYears([], 2026)).toEqual([2026])
  })
  it('falls back to current year when invalid', () => {
    expect(parseYear('2025', 2026)).toBe(2025)
    expect(parseYear('abc', 2026)).toBe(2026)
    expect(parseYear('99999', 2026)).toBe(2026)
    expect(parseYear(undefined, 2026)).toBe(2026)
  })
})
