import { createTestDb, type Row, type TestDb } from './harness'

let t: TestDb
beforeEach(async () => {
  t = await createTestDb()
})
afterEach(async () => {
  await t.close()
})

async function mkFarm(u: string, name: string, acreage: number, trees?: [string, number][], active = true) {
  const id = (
    await t.asUser(u, (tx) =>
      tx.query<{ id: string }>(
        `insert into farms(name, latitude, longitude, acreage, active) values ($1, 10.5, 76.2, $2, $3) returning id`,
        [name, acreage, active],
      ),
    )
  ).rows[0].id
  for (const [d, n] of trees ?? []) {
    await t.asUser(u, (tx) =>
      tx.query(`insert into farm_tree_counts(farm_id, effective_date, tree_count) values ($1, $2, $3)`, [id, d, n]),
    )
  }
  return id
}

const save = (u: string, date: string, category: string, amount: number, shares: { farm_id: string; amount: number }[]) =>
  t.asUser(u, async (tx) =>
    (
      await tx.query<{ save_expense: string }>(`select save_expense($1, $2, $3, null, $4::jsonb)`, [
        date,
        category,
        amount,
        JSON.stringify(shares),
      ])
    ).rows[0].save_expense,
  )

async function harvest(u: string, farm: string, date: string, method: 'mudi' | 'ton', qty: number) {
  const r = await t.asUser(u, (tx) =>
    method === 'mudi'
      ? tx.query<{ id: string }>(
          `insert into harvests(farm_id, harvest_date, method, large_mudi) values ($1, $2, 'mudi', $3) returning id`,
          [farm, date, qty],
        )
      : tx.query<{ id: string }>(
          `insert into harvests(farm_id, harvest_date, method, weight_ton) values ($1, $2, 'ton', $3) returning id`,
          [farm, date, qty],
        ),
  )
  return r.rows[0].id
}
const sell = (u: string, id: string, date: string, rate: number, transport = 0) =>
  t.asUser(u, (tx) =>
    tx.query(`insert into sales(harvest_id, sale_date, rate, transport_cost) values ($1, $2, $3, $4)`, [
      id,
      date,
      rate,
      transport,
    ]),
  )

test('save_expense splits stored as given', async () => {
  const u = await t.createUser()
  const a = await mkFarm(u, 'A', 14)
  const b = await mkFarm(u, 'B', 10)
  const id = await save(u, '2026-03-01', 'Labour', 10000, [
    { farm_id: a, amount: 5833.33 },
    { farm_id: b, amount: 4166.67 },
  ])
  const sh = await t.asUser(u, (tx) =>
    tx.query<Row>(`select farm_id, amount from expense_shares where expense_id = $1 order by amount desc`, [id]),
  )
  expect(sh.rows.map((r) => [r.farm_id, Number(r.amount)])).toEqual([
    [a, 5833.33],
    [b, 4166.67],
  ])
  const e = await t.asUser(u, (tx) => tx.query<Row>(`select category, user_id from expenses where id = $1`, [id]))
  expect(e.rows[0].category).toBe('labour')
  expect(e.rows[0].user_id).toBe(u)
})

test('rejects shares not summing', async () => {
  const u = await t.createUser()
  const a = await mkFarm(u, 'A', 14)
  await expect(save(u, '2026-03-01', 'labour', 100, [{ farm_id: a, amount: 99.99 }])).rejects.toThrow(
    'shares must add up to the total',
  )
  expect((await t.asUser(u, (tx) => tx.query('select 1 from expenses'))).rows).toHaveLength(0)
})

test('rejects 3-decimal shares', async () => {
  const u = await t.createUser()
  const a = await mkFarm(u, 'A', 14)
  const b = await mkFarm(u, 'B', 10)
  await expect(
    save(u, '2026-03-01', 'labour', 10.01, [
      { farm_id: a, amount: 5.005 },
      { farm_id: b, amount: 5.005 },
    ]),
  ).rejects.toThrow('shares must add up to the total')
})

test('rejects null share amount with friendly message', async () => {
  const u = await t.createUser()
  const a = await mkFarm(u, 'A', 14)
  await expect(
    t.asUser(u, (tx) =>
      tx.query(`select save_expense('2026-03-01', 'labour', 100, null, $1::jsonb)`, [
        JSON.stringify([{ farm_id: a }]),
      ]),
    ),
  ).rejects.toThrow('shares must add up to the total')
})

test('rejects negative share', async () => {
  const u = await t.createUser()
  const a = await mkFarm(u, 'A', 14)
  const b = await mkFarm(u, 'B', 10)
  await expect(
    save(u, '2026-03-01', 'labour', 100, [
      { farm_id: a, amount: 150 },
      { farm_id: b, amount: -50 },
    ]),
  ).rejects.toThrow('shares must add up to the total')
})

test('rejects duplicate farm', async () => {
  const u = await t.createUser()
  const a = await mkFarm(u, 'A', 14)
  await expect(
    save(u, '2026-03-01', 'labour', 100, [
      { farm_id: a, amount: 50 },
      { farm_id: a, amount: 50 },
    ]),
  ).rejects.toThrow('a farm appears twice')
})

test("rejects other user's farm", async () => {
  const u = await t.createUser()
  const other = await t.createUser()
  const a = await mkFarm(other, 'A', 14)
  await expect(save(u, '2026-03-01', 'labour', 100, [{ farm_id: a, amount: 100 }])).rejects.toThrow('farm not found')
})

test('rejects empty farm list', async () => {
  const u = await t.createUser()
  await expect(save(u, '2026-03-01', 'labour', 100, [])).rejects.toThrow('choose at least one farm')
})

test('delete expense cascades shares', async () => {
  const u = await t.createUser()
  const a = await mkFarm(u, 'A', 14)
  const id = await save(u, '2026-03-01', 'labour', 100, [{ farm_id: a, amount: 100 }])
  await t.asUser(u, (tx) => tx.query('delete from expenses where id = $1', [id]))
  expect((await t.asService((tx) => tx.query('select 1 from expense_shares'))).rows).toHaveLength(0)
})

test('RLS: other user cannot see expense or shares', async () => {
  const u = await t.createUser()
  const other = await t.createUser()
  const a = await mkFarm(u, 'A', 14)
  const id = await save(u, '2026-03-01', 'labour', 100, [{ farm_id: a, amount: 100 }])
  for (const tbl of ['expenses', 'expense_shares', 'farm_money_monthly', 'expense_category_monthly']) {
    expect((await t.asUser(other, (tx) => tx.query(`select * from ${tbl}`))).rows).toHaveLength(0)
  }
  const o = await mkFarm(other, 'O', 1)
  await expect(
    t.asUser(other, (tx) =>
      tx.query(`insert into expense_shares(expense_id, farm_id, amount) values ($1, $2, 5)`, [id, o]),
    ),
  ).rejects.toThrow()
})

test('farm_money_monthly: revenue by sale month, expenses by expense month', async () => {
  const u = await t.createUser()
  const a = await mkFarm(u, 'A', 14)
  const b = await mkFarm(u, 'B', 10)
  const h = await harvest(u, a, '2026-01-30', 'mudi', 10) // 2000 nuts
  await sell(u, h, '2026-02-03', 15, 500) // net 29500
  await save(u, '2026-03-05', 'labour', 10000, [
    { farm_id: a, amount: 5833.33 },
    { farm_id: b, amount: 4166.67 },
  ])
  await save(u, '2026-02-10', 'fuel', 1000, [{ farm_id: a, amount: 1000 }])
  const r = await t.asUser(u, (tx) =>
    tx.query<Row>(
      `select farm_id, month::text as month, revenue, expenses, profit from farm_money_monthly order by farm_id = $1 desc, month`,
      [a],
    ),
  )
  const rows = r.rows.map((x) => [x.farm_id, x.month, Number(x.revenue), Number(x.expenses), Number(x.profit)])
  expect(rows).toEqual([
    [a, '2026-02-01', 29500, 1000, 28500],
    [a, '2026-03-01', 0, 5833.33, -5833.33],
    [b, '2026-03-01', 0, 4166.67, -4166.67],
  ])
  const c = await t.asUser(u, (tx) =>
    tx.query<Row>(
      `select farm_id, month::text as month, category, amount from expense_category_monthly where month = '2026-03-01' order by amount desc`,
    ),
  )
  expect(c.rows.map((x) => [x.farm_id, x.category, Number(x.amount)])).toEqual([
    [a, 'labour', 5833.33],
    [b, 'labour', 4166.67],
  ])
})

const yearRows = (u: string, y: number) =>
  t.asUser(u, (tx) => tx.query<Row>(`select * from farm_money_year($1) order by farm_name`, [y]))

test('farm_money_year lists farm with no data as zeros', async () => {
  const u = await t.createUser()
  const a = await mkFarm(u, 'A', 14)
  const r = await yearRows(u, 2020)
  expect(r.rows).toHaveLength(1)
  const x = r.rows[0]
  expect(x.farm_id).toBe(a)
  expect(x.farm_name).toBe('A')
  expect(Number(x.acreage)).toBe(14)
  expect(x.trees).toBe(0)
  for (const k of ['revenue', 'expenses', 'profit', 'nuts', 'tons']) expect(Number(x[k])).toBe(0)
})

test('farm_money_year sums money and production by year', async () => {
  const u = await t.createUser()
  const a = await mkFarm(u, 'A', 14, [['2020-01-01', 100]])
  const h = await harvest(u, a, '2026-01-10', 'mudi', 10)
  await sell(u, h, '2026-01-12', 10, 100) // 2000*10-100 = 19900
  const ht = await harvest(u, a, '2026-02-10', 'ton', 2.5)
  await sell(u, ht, '2027-01-02', 100) // next year's revenue
  await harvest(u, a, '2025-12-31', 'mudi', 5) // other year nuts
  await save(u, '2026-04-01', 'labour', 900, [{ farm_id: a, amount: 900 }])
  await save(u, '2027-04-01', 'labour', 700, [{ farm_id: a, amount: 700 }])
  const x = (await yearRows(u, 2026)).rows[0]
  expect(Number(x.revenue)).toBe(19900)
  expect(Number(x.expenses)).toBe(900)
  expect(Number(x.profit)).toBe(19000)
  expect(Number(x.nuts)).toBe(2000)
  expect(Number(x.tons)).toBe(2.5)
})

test('farm_money_year trees at Dec 31 for past year', async () => {
  const u = await t.createUser()
  await mkFarm(u, 'A', 14, [
    ['2020-01-01', 100],
    ['2021-06-01', 120],
    ['2022-03-01', 150],
  ])
  expect((await yearRows(u, 2021)).rows[0].trees).toBe(120)
  expect((await yearRows(u, 2020)).rows[0].trees).toBe(100)
  expect((await yearRows(u, 2023)).rows[0].trees).toBe(150)
})

test('inactive farm excluded from farm_money_year', async () => {
  const u = await t.createUser()
  const other = await t.createUser()
  await mkFarm(u, 'A', 14)
  await mkFarm(u, 'Z', 5, undefined, false)
  await mkFarm(other, 'O', 5)
  const r = await yearRows(u, 2026)
  expect(r.rows.map((x) => x.farm_name)).toEqual(['A'])
})

test('migration 0013 moves legacy expenses into shares', async () => {
  const old = await createTestDb({ upTo: '0012' })
  try {
    const u = await old.createUser()
    const farm = (
      await old.asUser(u, (tx) =>
        tx.query<{ id: string }>(
          `insert into farms(name, latitude, longitude, acreage) values ('F', 10.5, 76.2, 5) returning id`,
        ),
      )
    ).rows[0].id
    await old.asUser(u, (tx) =>
      tx.query(`insert into expenses(farm_id, date, category, amount) values ($1, '2026-03-01', 'labour', 500)`, [farm]),
    )
    await old.applyMigration('0013')
    const e = await old.asUser(u, (tx) => tx.query<Row>(`select user_id from expenses`))
    expect(e.rows).toHaveLength(1)
    expect(e.rows[0].user_id).toBe(u)
    const s = await old.asUser(u, (tx) => tx.query<Row>(`select farm_id, amount from expense_shares`))
    expect(s.rows).toHaveLength(1)
    expect(s.rows[0].farm_id).toBe(farm)
    expect(Number(s.rows[0].amount)).toBe(500)
  } finally {
    await old.close()
  }
})
