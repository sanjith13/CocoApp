import { createTestDb, type Row, type TestDb } from './harness'

let t: TestDb
beforeEach(async () => {
  t = await createTestDb()
})
afterEach(async () => {
  await t.close()
})

async function setup() {
  const u = await t.createUser()
  const r = await t.asUser(u, (tx) =>
    tx.query<{ id: string }>(
      `insert into farms(name, latitude, longitude, acreage) values ('F', 10.5, 76.2, 5) returning id`,
    ),
  )
  return { u, farm: r.rows[0].id }
}

type G = { lm?: number; ll?: number; sm?: number; sl?: number }
async function harvest(u: string, farm: string, date: string, g: G = { lm: 10 }) {
  const r = await t.asUser(u, (tx) =>
    tx.query<{ id: string }>(
      `insert into harvests(farm_id, harvest_date, method, large_mudi, large_loose, small_mudi, small_loose)
       values ($1, $2, 'mudi', $3, $4, $5, $6) returning id`,
      [farm, date, g.lm ?? 0, g.ll ?? 0, g.sm ?? 0, g.sl ?? 0],
    ),
  )
  return r.rows[0].id
}

const sell = (u: string, id: string, date: string, rate = 15, transport = 0) =>
  t.asUser(u, (tx) =>
    tx.query(`insert into sales(harvest_id, sale_date, rate, transport_cost) values ($1, $2, $3, $4)`, [
      id,
      date,
      rate,
      transport,
    ]),
  )

const nuts = async (u: string, id: string) =>
  (await t.asUser(u, (tx) => tx.query<Row>('select coconut_count from harvests where id = $1', [id]))).rows[0]
    .coconut_count

test('billable nuts mixes grades', async () => {
  const { u, farm } = await setup()
  const id = await harvest(u, farm, '2026-01-10', { lm: 80, ll: 15, sm: 10 })
  expect(await nuts(u, id)).toBe(17015)
})

test('odd small loose rounds down', async () => {
  const { u, farm } = await setup()
  const id = await harvest(u, farm, '2026-01-10', { sm: 0.5, sl: 15 })
  expect(await nuts(u, id)).toBe(57)
})

test('ton harvest rejects grade fields', async () => {
  const { u, farm } = await setup()
  await expect(
    t.asUser(u, (tx) =>
      tx.query(
        `insert into harvests(farm_id, harvest_date, method, large_mudi, weight_ton) values ($1, '2026-01-10', 'ton', 1, 2)`,
        [farm],
      ),
    ),
  ).rejects.toThrow(/check/)
})

test('mudi harvest needs some nuts', async () => {
  const { u, farm } = await setup()
  await expect(harvest(u, farm, '2026-01-10', {})).rejects.toThrow(/check/)
  // one small loose nut rounds down to zero billable
  await expect(harvest(u, farm, '2026-01-11', { sl: 1 })).rejects.toThrow(/check/)
})

test('one sale per harvest', async () => {
  const { u, farm } = await setup()
  const id = await harvest(u, farm, '2026-01-10')
  await sell(u, id, '2026-01-10')
  await expect(sell(u, id, '2026-01-11')).rejects.toMatchObject({ code: '23505' })
})

test('sale before harvest date rejected', async () => {
  const { u, farm } = await setup()
  const id = await harvest(u, farm, '2026-01-10')
  await expect(sell(u, id, '2026-01-09')).rejects.toThrow(/sale date/)
  await sell(u, id, '2026-01-10')
  await expect(
    t.asUser(u, (tx) => tx.query(`update sales set sale_date = '2026-01-01' where harvest_id = $1`, [id])),
  ).rejects.toThrow(/sale date/)
})

test('harvest date cannot pass sale date', async () => {
  const { u, farm } = await setup()
  const id = await harvest(u, farm, '2026-01-10')
  await sell(u, id, '2026-01-12')
  await expect(
    t.asUser(u, (tx) => tx.query(`update harvests set harvest_date = '2026-01-13' where id = $1`, [id])),
  ).rejects.toThrow(/sale date/)
  await t.asUser(u, (tx) => tx.query(`update harvests set harvest_date = '2026-01-12' where id = $1`, [id]))
})

test('method change blocked while sold', async () => {
  const { u, farm } = await setup()
  const id = await harvest(u, farm, '2026-01-10')
  await sell(u, id, '2026-01-10')
  const change = `update harvests set method = 'ton', weight_ton = 1, large_mudi = 0 where id = $1`
  await expect(t.asUser(u, (tx) => tx.query(change, [id]))).rejects.toThrow(/delete the sale/)
  // after deleting the sale the change is allowed
  await t.asUser(u, async (tx) => {
    await tx.query('delete from sales where harvest_id = $1', [id])
    await tx.query(change, [id])
  })
})

async function rate(u: string, date: string, r: number) {
  await t.asUser(u, (tx) =>
    tx.query(
      `insert into market_rates(market_name, date, rate_type, rate) values ('K', $1, 'whole_nut_per_nut', $2)`,
      [date, r],
    ),
  )
}
const stat = async (u: string, id: string) =>
  (await t.asUser(u, (tx) => tx.query<Row>('select * from harvest_stats where id = $1', [id]))).rows[0]

test('stats: unsold has estimate, sold has revenue', async () => {
  const { u, farm } = await setup()
  const id = await harvest(u, farm, '2026-02-01') // 10 large mudi = 2000 nuts
  await rate(u, '2026-02-01', 12)
  let s = await stat(u, id)
  expect(Number(s.estimated_revenue)).toBe(24000)
  expect(s.revenue).toBeNull()
  expect(s.net_revenue).toBeNull()
  expect(s.sale_id).toBeNull()
  await sell(u, id, '2026-02-03', 15, 500)
  s = await stat(u, id)
  expect(Number(s.revenue)).toBe(30000)
  expect(Number(s.net_revenue)).toBe(29500)
  expect(s.estimated_revenue).toBeNull()
  expect(Number(s.expected_at_sale)).toBe(24000)
  expect(Number(s.sale_rate)).toBe(15)
  expect(Number(s.transport_cost)).toBe(500)
})

test('expected_at_sale null when no rate on/before sale date', async () => {
  const { u, farm } = await setup()
  const id = await harvest(u, farm, '2026-02-01')
  await rate(u, '2026-02-10', 12) // after the sale
  expect((await stat(u, id)).expected_at_sale).toBeNull() // unsold
  await sell(u, id, '2026-02-03')
  expect((await stat(u, id)).expected_at_sale).toBeNull()
})

test('sales_monthly groups by sale date', async () => {
  const { u, farm } = await setup()
  const id = await harvest(u, farm, '2026-01-30')
  await sell(u, id, '2026-02-03', 15, 500)
  const r = await t.asUser(u, (tx) =>
    tx.query<Row>(`select method, month::text as month, gross, transport, net from sales_monthly`),
  )
  expect(r.rows).toHaveLength(1)
  expect(r.rows[0].month).toBe('2026-02-01')
  expect(Number(r.rows[0].gross)).toBe(30000)
  expect(Number(r.rows[0].transport)).toBe(500)
  expect(Number(r.rows[0].net)).toBe(29500)
})

test('revenue_ytd uses net and sale year', async () => {
  const { u, farm } = await setup()
  const y = new Date(Date.now() + 5.5 * 3600_000).getUTCFullYear()
  // harvested last year, sold this year: counts
  const a = await harvest(u, farm, `${y - 1}-12-30`)
  await sell(u, a, `${y}-01-02`, 10, 100) // 2000 * 10 - 100 = 19900
  // harvested this year, sold next year: does not count
  const b = await harvest(u, farm, `${y}-03-01`)
  await sell(u, b, `${y + 1}-01-02`, 10)
  const r = await t.asUser(u, (tx) => tx.query<Row>('select revenue_ytd from dashboard_kpis()'))
  expect(Number(r.rows[0].revenue_ytd)).toBe(19900)
})

test('RLS: other user cannot read or insert sale', async () => {
  const { u, farm } = await setup()
  const other = await t.createUser()
  const id = await harvest(u, farm, '2026-01-10')
  await sell(u, id, '2026-01-10')
  for (const tbl of ['sales', 'sales_monthly']) {
    expect((await t.asUser(other, (tx) => tx.query(`select * from ${tbl}`))).rows).toHaveLength(0)
  }
  const id2 = await harvest(u, farm, '2026-01-11')
  await expect(sell(other, id2, '2026-01-11')).rejects.toThrow()
})

test('migration 0012 moves legacy data', async () => {
  const old = await createTestDb({ upTo: '0011' })
  try {
    const u = await old.createUser()
    const farm = (
      await old.asUser(u, (tx) =>
        tx.query<{ id: string }>(
          `insert into farms(name, latitude, longitude, acreage) values ('F', 10.5, 76.2, 5) returning id`,
        ),
      )
    ).rows[0].id
    const h = (
      await old.asUser(u, (tx) =>
        tx.query<{ id: string }>(
          `insert into harvests(farm_id, harvest_date, method, mudi_count, extra_nuts, sale_rate)
           values ($1, '2026-01-10', 'mudi', 10, 5, 14) returning id`,
          [farm],
        ),
      )
    ).rows[0].id
    await old.asUser(u, (tx) =>
      tx.query(
        `insert into harvests(farm_id, harvest_date, method, weight_ton) values ($1, '2026-02-10', 'ton', 2)`,
        [farm],
      ),
    )
    await old.asUser(u, async (tx) => {
      await tx.query(
        `insert into market_rates(market_name, date, rate_type, rate, source, harvest_id)
         values ('K', '2026-01-10', 'whole_nut_per_nut', 14, 'harvest_form', $1)`,
        [h],
      )
      await tx.query(
        `insert into market_rates(market_name, date, rate_type, rate) values ('K', '2026-01-09', 'whole_nut_per_nut', 13)`,
      )
    })
    await old.applyMigration('0012')
    const hv = await old.asUser(u, (tx) =>
      tx.query<Row>(`select large_mudi, large_loose, small_mudi, coconut_count from harvests where id = $1`, [h]),
    )
    expect(Number(hv.rows[0].large_mudi)).toBe(10)
    expect(hv.rows[0].large_loose).toBe(5)
    expect(Number(hv.rows[0].small_mudi)).toBe(0)
    expect(hv.rows[0].coconut_count).toBe(2005)
    const sales = await old.asUser(u, (tx) =>
      tx.query<Row>(`select sale_date::text as d, rate, transport_cost, market_name from sales`),
    )
    expect(sales.rows).toHaveLength(1)
    expect(sales.rows[0].d).toBe('2026-01-10')
    expect(Number(sales.rows[0].rate)).toBe(14)
    expect(Number(sales.rows[0].transport_cost)).toBe(0)
    expect(sales.rows[0].market_name).toBe('K')
    const mr = await old.asUser(u, (tx) => tx.query<Row>(
        `select source, rate, market_name, date::text as d, harvest_id from market_rates order by date`,
      ),
    )
    expect(mr.rows).toHaveLength(2)
    expect(Number(mr.rows[0].rate)).toBe(13)
    expect(mr.rows[1].source).toBe('manual')
    expect(Number(mr.rows[1].rate)).toBe(14)
    expect(mr.rows[1].market_name).toBe('K')
    expect(mr.rows[1].d).toBe('2026-01-10')
    expect(mr.rows[1].harvest_id).toBeNull()
    expect(mr.rows.filter((r) => r.source === 'harvest_form')).toHaveLength(0)
    const ton = await old.asUser(u, (tx) =>
      tx.query<Row>(`select count(*)::int as n from harvests where method = 'ton'`),
    )
    expect(ton.rows[0].n).toBe(1)
  } finally {
    await old.close()
  }
})
