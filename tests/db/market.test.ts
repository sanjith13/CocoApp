import { createTestDb, type Row, type TestDb } from './harness'

let t: TestDb
beforeEach(async () => {
  t = await createTestDb()
})
afterEach(async () => {
  await t.close()
})

const TODAY = '2026-11-29'
const iso = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10))

const rate = (u: string, date: string, type: string, r: number, market = 'Kangayam') =>
  t.asUser(u, (tx) =>
    tx.query(`insert into market_rates(market_name, date, rate_type, rate) values ($1, $2, $3, $4)`, [
      market,
      date,
      type,
      r,
    ]),
  )

const kpis = (u: string, year = 2026) =>
  t.asUser(u, async (tx) =>
    (await tx.query<Row>(`select * from market_kpis($1, $2::date) order by rate_type`, [year, TODAY])).rows,
  )

async function seedRates(u: string) {
  await rate(u, '2026-11-29', 'whole_nut_per_nut', 21)
  await rate(u, '2026-11-23', 'whole_nut_per_nut', 23) // first day of the 7-day window
  await rate(u, '2026-11-22', 'whole_nut_per_nut', 25) // outside 7d, inside 30d
  await rate(u, '2026-10-31', 'whole_nut_per_nut', 27) // first day of the 30-day window
  await rate(u, '2026-10-30', 'whole_nut_per_nut', 30) // outside 30d
  await rate(u, '2026-02-10', 'whole_nut_per_nut', 18)
  await rate(u, '2025-06-01', 'whole_nut_per_nut', 40) // other year
  await rate(u, '2026-11-20', 'copra_per_kg', 150)
}

describe('market_kpis', () => {
  it('computes latest, 7/30-day, year avg, high and low for the caller', async () => {
    const u = await t.createUser()
    await seedRates(u)
    const rows = await kpis(u)
    expect(rows).toHaveLength(2)
    const w = rows.find((r) => r.rate_type === 'whole_nut_per_nut')!
    expect(Number(w.latest_rate)).toBe(21)
    expect(iso(w.latest_date)).toBe('2026-11-29')
    expect(Number(w.avg_7d)).toBe(22)
    expect(Number(w.avg_30d)).toBe(24)
    expect(Number(w.avg_year)).toBeCloseTo((21 + 23 + 25 + 27 + 30 + 18) / 6, 4)
    expect(Number(w.high_year)).toBe(30)
    expect(Number(w.low_year)).toBe(18)
    const c = rows.find((r) => r.rate_type === 'copra_per_kg')!
    expect(Number(c.latest_rate)).toBe(150)
    expect(c.avg_7d).toBeNull()
    expect(Number(c.avg_30d)).toBe(150)
  })

  it('a past year gives that year stats while windows still end today', async () => {
    const u = await t.createUser()
    await seedRates(u)
    const w = (await kpis(u, 2025)).find((r) => r.rate_type === 'whole_nut_per_nut')!
    expect(Number(w.avg_year)).toBe(40)
    expect(Number(w.high_year)).toBe(40)
    expect(Number(w.avg_7d)).toBe(22)
    expect(Number(w.latest_rate)).toBe(21)
  })

  it('never shows another users rates', async () => {
    const a = await t.createUser()
    const b = await t.createUser()
    await seedRates(a)
    expect(await kpis(b)).toHaveLength(0)
  })
})

describe('selling_rate_avg', () => {
  async function sale(u: string, farm: string, date: string, method: 'mudi' | 'ton', saleDate: string, r: number) {
    const h = (
      await t.asUser(u, (tx) =>
        method === 'mudi'
          ? tx.query<{ id: string }>(
              `insert into harvests(farm_id, harvest_date, method, large_mudi) values ($1, $2, 'mudi', 5) returning id`,
              [farm, date],
            )
          : tx.query<{ id: string }>(
              `insert into harvests(farm_id, harvest_date, method, weight_ton) values ($1, $2, 'ton', 2) returning id`,
              [farm, date],
            ),
      )
    ).rows[0].id
    await t.asUser(u, (tx) =>
      tx.query(`insert into sales(harvest_id, sale_date, rate) values ($1, $2, $3)`, [h, saleDate, r]),
    )
  }
  const farm = async (u: string) =>
    (
      await t.asUser(u, (tx) =>
        tx.query<{ id: string }>(
          `insert into farms(name, latitude, longitude, acreage) values ('F', 10.5, 76.2, 1) returning id`,
        ),
      )
    ).rows[0].id

  it('splits by method, plain mean, selected year only', async () => {
    const u = await t.createUser()
    const f = await farm(u)
    await sale(u, f, '2026-01-01', 'mudi', '2026-01-05', 20)
    await sale(u, f, '2026-02-01', 'mudi', '2026-02-05', 24)
    await sale(u, f, '2026-03-01', 'ton', '2026-03-05', 30000)
    await sale(u, f, '2025-03-01', 'mudi', '2025-03-05', 99)
    const r = (
      await t.asUser(u, (tx) => tx.query<Row>(`select * from selling_rate_avg($1)`, [2026]))
    ).rows[0]
    expect(Number(r.avg_per_nut)).toBe(22)
    expect(Number(r.sales_per_nut)).toBe(2)
    expect(Number(r.avg_per_ton)).toBe(30000)
    expect(Number(r.sales_per_ton)).toBe(1)
  })

  it('filters by farm when given', async () => {
    const u = await t.createUser()
    const f1 = await farm(u)
    const f2 = await farm(u)
    await sale(u, f1, '2026-01-01', 'mudi', '2026-01-05', 20)
    await sale(u, f2, '2026-01-01', 'mudi', '2026-01-05', 30)
    const r = (
      await t.asUser(u, (tx) => tx.query<Row>(`select * from selling_rate_avg($1, $2::uuid)`, [2026, f2]))
    ).rows[0]
    expect(Number(r.avg_per_nut)).toBe(30)
    expect(Number(r.sales_per_nut)).toBe(1)
  })

  it('returns nulls and zero counts with no sales, and hides other users', async () => {
    const a = await t.createUser()
    const b = await t.createUser()
    const f = await farm(a)
    await sale(a, f, '2026-01-01', 'mudi', '2026-01-05', 20)
    const r = (await t.asUser(b, (tx) => tx.query<Row>(`select * from selling_rate_avg(2026)`))).rows[0]
    expect(r.avg_per_nut).toBeNull()
    expect(Number(r.sales_per_nut)).toBe(0)
    expect(r.avg_per_ton).toBeNull()
    expect(Number(r.sales_per_ton)).toBe(0)
  })
})

describe('market views', () => {
  it('monthly range merges markets with min, max and avg', async () => {
    const u = await t.createUser()
    await rate(u, '2026-03-02', 'whole_nut_per_nut', 20, 'A')
    await rate(u, '2026-03-20', 'whole_nut_per_nut', 26, 'B')
    await rate(u, '2026-03-25', 'whole_nut_per_nut', 23, 'A')
    const rows = (await t.asUser(u, (tx) => tx.query<Row>(`select * from market_rate_monthly_range`))).rows
    expect(rows).toHaveLength(1)
    expect(iso(rows[0].month)).toBe('2026-03-01')
    expect(Number(rows[0].min_rate)).toBe(20)
    expect(Number(rows[0].max_rate)).toBe(26)
    expect(Number(rows[0].avg_rate)).toBe(23)
  })

  it('seasonal averages each calendar month across years and counts months', async () => {
    const u = await t.createUser()
    await rate(u, '2025-03-10', 'whole_nut_per_nut', 20)
    await rate(u, '2026-03-10', 'whole_nut_per_nut', 30)
    await rate(u, '2026-03-12', 'whole_nut_per_nut', 40) // 2026-03 monthly avg 35
    await rate(u, '2026-04-10', 'whole_nut_per_nut', 10)
    const rows = (
      await t.asUser(u, (tx) => tx.query<Row>(`select * from market_rate_seasonal order by cal_month`))
    ).rows
    expect(rows).toHaveLength(2)
    expect(Number(rows[0].cal_month)).toBe(3)
    expect(Number(rows[0].months)).toBe(2)
    expect(Number(rows[0].avg_rate)).toBe(27.5) // mean of the monthly averages 20 and 35
    expect(Number(rows[1].months)).toBe(1)
  })

  it('views hide other users', async () => {
    const a = await t.createUser()
    const b = await t.createUser()
    await rate(a, '2026-03-10', 'whole_nut_per_nut', 20)
    for (const v of ['market_rate_monthly_range', 'market_rate_seasonal']) {
      expect((await t.asUser(b, (tx) => tx.query(`select * from ${v}`))).rows).toHaveLength(0)
    }
  })
})

describe('mandi_prices', () => {
  type Q = { query: (s: string, p?: unknown[]) => Promise<unknown> }
  const ins = (tx: Q, date: string, modal: number, market = 'Pollachi') =>
    tx.query(
      `insert into mandi_prices(arrival_date, state, district, market, commodity, variety, grade, min_price, max_price, modal_price)
       values ($1, 'Tamil Nadu', 'Coimbatore', $2, 'Coconut', 'Local', 'FAQ', 1000, 2000, $3)
       on conflict (arrival_date, state, district, market, commodity, variety, grade)
       do update set modal_price = excluded.modal_price, fetched_at = now()`,
      [date, market, modal],
    )

  it('users can select but not write', async () => {
    const u = await t.createUser()
    await t.asService((tx) => ins(tx, '2026-11-28', 1500))
    expect((await t.asUser(u, (tx) => tx.query(`select * from mandi_prices`))).rows).toHaveLength(1)
    await expect(t.asUser(u, (tx) => ins(tx, '2026-11-29', 1600))).rejects.toThrow()
    // update/delete affect no rows (no policy)
    await t.asUser(u, (tx) => tx.query(`update mandi_prices set modal_price = 1`))
    await t.asUser(u, (tx) => tx.query(`delete from mandi_prices`))
    const r = await t.asService((tx) => tx.query<Row>(`select modal_price from mandi_prices`))
    expect(r.rows).toHaveLength(1)
    expect(Number(r.rows[0].modal_price)).toBe(1500)
  })

  it('upsert on the unique key is idempotent', async () => {
    await t.asService((tx) => ins(tx, '2026-11-28', 1500))
    await t.asService((tx) => ins(tx, '2026-11-28', 1550))
    const rows = (await t.asService((tx) => tx.query<Row>(`select * from mandi_prices`))).rows
    expect(rows).toHaveLength(1)
    expect(Number(rows[0].modal_price)).toBe(1550)
  })

  it('mandi_latest returns the newest row per market, commodity and variety', async () => {
    const u = await t.createUser()
    await t.asService(async (tx) => {
      await ins(tx, '2026-11-27', 1400)
      await ins(tx, '2026-11-28', 1500)
      await ins(tx, '2026-11-26', 900, 'Udumalpet')
    })
    const rows = (await t.asUser(u, (tx) => tx.query<Row>(`select * from mandi_latest order by market`))).rows
    expect(rows).toHaveLength(2)
    expect(rows[0].market).toBe('Pollachi')
    expect(Number(rows[0].modal_price)).toBe(1500)
    expect(rows[1].market).toBe('Udumalpet')
  })
})
