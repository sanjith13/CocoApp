import { createTestDb, type Row, type TestDb } from './harness'

let t: TestDb
beforeEach(async () => {
  t = await createTestDb()
})
afterEach(async () => {
  await t.close()
})

async function mkFarm(u: string, name = 'F', trees?: number, extra = '') {
  const id = (
    await t.asUser(u, (tx) =>
      tx.query<{ id: string }>(
        `insert into farms(name, latitude, longitude, acreage) values ($1, 10.5, 76.2, 2) returning id`,
        [name],
      ),
    )
  ).rows[0].id
  if (trees !== undefined) {
    await t.asService((tx) =>
      tx.query(`insert into farm_tree_counts(farm_id, effective_date, tree_count) values ($1, '2020-01-01', $2)`, [
        id,
        trees,
      ]),
    )
  }
  if (extra) await t.asUser(u, (tx) => tx.query(`update farms set ${extra} where id = $1`, [id]))
  return id
}
const fid = async (name: string) =>
  (await t.db.query<{ id: string }>('select id from fertilizer_master where name like $1', [name + '%'])).rows[0].id

const save = (
  u: string,
  farm: string,
  fert: string,
  o: { kg?: number | null; loads?: number | null; price?: number | null; cost?: number | null; date?: string } = {},
) =>
  t.asUser(u, async (tx) =>
    (
      await tx.query<{ save_fertilizer_application: string }>(
        `select save_fertilizer_application($1, $2, $3, $4, $5, $6, $7, null)`,
        [farm, o.date ?? '2026-03-01', fert, o.kg ?? null, o.loads ?? null, o.price ?? null, o.cost ?? null],
      )
    ).rows[0].save_fertilizer_application,
  )

const expenses = () => t.db.query<Row>('select * from expenses')
const shares = () => t.db.query<Row>('select * from expense_shares')

test('seeds 8 load fertilizers', async () => {
  const r = await t.db.query<Row>(`select * from fertilizer_master where unit = 'load' and user_id is null`)
  expect(r.rows).toHaveLength(8)
  const g = r.rows.find((x) => x.name === 'Aatan Pulukkai (Goat manure)')!
  expect(Number(g.n_pct)).toBe(3)
  expect(Number(g.kg_per_load)).toBe(2000)
  expect(g.name_ta).toBe('ஆட்டான் புளுக்கை')
})

test('load application: kg, cost, NPK, one expense with one share', async () => {
  const u = await t.createUser()
  const farm = await mkFarm(u, 'F', 100)
  const id = await save(u, farm, await fid('Aatan'), { loads: 3, price: 4000 })
  const a = (await t.asUser(u, (tx) => tx.query<Row>('select * from fertilizer_npk where id = $1', [id]))).rows[0]
  expect(Number(a.quantity_kg)).toBe(6000)
  expect(Number(a.cost)).toBe(12000)
  expect(Number(a.n_kg)).toBe(180)
  expect(Number(a.p_kg)).toBe(60)
  expect(Number(a.k_kg)).toBe(120)
  expect(a.unit).toBe('load')
  expect(Number(a.cost_per_nutrient_kg)).toBeCloseTo(12000 / 360, 6)
  const e = (await expenses()).rows
  expect(e).toHaveLength(1)
  expect(Number(e[0].amount)).toBe(12000)
  expect(e[0].category).toBe('fertilizer')
  expect(e[0].user_id).toBe(u)
  const s = (await shares()).rows
  expect(s).toHaveLength(1)
  expect(s[0].farm_id).toBe(farm)
  expect(Number(s[0].amount)).toBe(12000)
})

test('kg application without cost makes no expense; with cost does', async () => {
  const u = await t.createUser()
  const farm = await mkFarm(u)
  const urea = await fid('Urea')
  const a = await save(u, farm, urea, { kg: 50 })
  expect((await expenses()).rows).toHaveLength(0)
  const row = (await t.db.query<Row>('select * from fertilizer_applications where id = $1', [a])).rows[0]
  expect(row.cost).toBeNull()
  expect(row.expense_id).toBeNull()
  await save(u, farm, urea, { kg: 50, cost: 900 })
  expect((await expenses()).rows).toHaveLength(1)
})

test('rpc errors', async () => {
  const u = await t.createUser()
  const other = await t.createUser()
  const farm = await mkFarm(u)
  const goat = await fid('Aatan')
  const urea = await fid('Urea')
  await expect(save(other, farm, urea, { kg: 1 })).rejects.toThrow('farm not found')
  await expect(save(u, farm, '00000000-0000-0000-0000-000000000000', { kg: 1 })).rejects.toThrow('fertilizer not found')
  await expect(save(u, farm, goat, { price: 100 })).rejects.toThrow('enter loads and price per load')
  await expect(save(u, farm, goat, { loads: 2 })).rejects.toThrow('enter loads and price per load')
  await expect(save(u, farm, goat, { loads: 0, price: 5 })).rejects.toThrow('enter loads and price per load')
  await expect(save(u, farm, urea, {})).rejects.toThrow('enter quantity in kg')
  await expect(save(u, farm, urea, { kg: 0 })).rejects.toThrow('enter quantity in kg')
})

test('linked expense cannot be updated or deleted directly', async () => {
  const u = await t.createUser()
  const farm = await mkFarm(u)
  await save(u, farm, await fid('Aatan'), { loads: 1, price: 100 })
  const msg = 'this expense comes from the fertilizer log — delete the application instead'
  await expect(t.asUser(u, (tx) => tx.query('update expenses set amount = 5'))).rejects.toThrow(msg)
  await expect(t.asUser(u, (tx) => tx.query('delete from expenses'))).rejects.toThrow(msg)
  expect((await expenses()).rows).toHaveLength(1)
})

test('deleting the application removes its expense and share', async () => {
  const u = await t.createUser()
  const farm = await mkFarm(u)
  const a = await save(u, farm, await fid('Aatan'), { loads: 1, price: 100 })
  await t.asUser(u, (tx) => tx.query('delete from fertilizer_applications where id = $1', [a]))
  expect((await expenses()).rows).toHaveLength(0)
  expect((await shares()).rows).toHaveLength(0)
})

test('deleting the farm leaves no fertilizer expense', async () => {
  const u = await t.createUser()
  const farm = await mkFarm(u)
  await save(u, farm, await fid('Aatan'), { loads: 1, price: 100 })
  await t.asUser(u, (tx) => tx.query('delete from farms where id = $1', [farm]))
  expect((await expenses()).rows).toHaveLength(0)
  expect((await shares()).rows).toHaveLength(0)
})

test('master NPK edit does not change past applications', async () => {
  const u = await t.createUser()
  const farm = await mkFarm(u)
  const goat = await fid('Aatan')
  const a = await save(u, farm, goat, { loads: 3, price: 4000 })
  await t.asService((tx) => tx.query(`update fertilizer_master set n_pct = 10 where id = $1`, [goat]))
  const r = (await t.asUser(u, (tx) => tx.query<Row>('select n_kg from fertilizer_npk where id = $1', [a]))).rows[0]
  expect(Number(r.n_kg)).toBe(180)
  const b = await save(u, farm, goat, { loads: 3, price: 4000 })
  const r2 = (await t.asUser(u, (tx) => tx.query<Row>('select n_kg from fertilizer_npk where id = $1', [b]))).rows[0]
  expect(Number(r2.n_kg)).toBe(600)
})

test('npk_progress: default targets, override, zero trees, applied totals', async () => {
  const u = await t.createUser()
  const def = await mkFarm(u, 'A default', 1000)
  await mkFarm(u, 'B override', 100, 'npk_target_n_g = 1000, npk_target_p_g = 0')
  await mkFarm(u, 'C empty')
  await save(u, def, await fid('Aatan'), { loads: 3, price: 4000, date: '2026-03-01' })
  await save(u, def, await fid('Aatan'), { loads: 1, price: 4000, date: '2025-03-01' })
  const r = (await t.asUser(u, (tx) => tx.query<Row>('select * from npk_progress(2026)'))).rows
  expect(r.map((x) => x.farm_name)).toEqual(['A default', 'B override', 'C empty'])
  expect(r[0].trees).toBe(1000)
  expect(Number(r[0].target_n_kg)).toBe(560)
  expect(Number(r[0].target_p_kg)).toBe(320)
  expect(Number(r[0].target_k_kg)).toBe(1200)
  expect(Number(r[0].applied_n_kg)).toBe(180)
  expect(Number(r[0].applied_k_kg)).toBe(120)
  expect(Number(r[1].target_n_kg)).toBe(100)
  expect(Number(r[1].target_p_kg)).toBe(0)
  expect(Number(r[1].target_k_kg)).toBe(120)
  expect(Number(r[1].applied_n_kg)).toBe(0)
  expect(r[2].trees).toBe(0)
  expect(Number(r[2].target_n_kg)).toBe(0)
})

test('npk_progress only shows the caller own active farms', async () => {
  const u = await t.createUser()
  const v = await t.createUser()
  await mkFarm(v, 'Theirs', 10)
  const mine = await mkFarm(u, 'Mine', 10)
  await t.asUser(u, (tx) => tx.query(`update farms set active = false where id = $1`, [mine]))
  const r = (await t.asUser(u, (tx) => tx.query<Row>('select * from npk_progress(2026)'))).rows
  expect(r).toHaveLength(0)
})

test('migration backfills legacy applications from the master', async () => {
  const old = await createTestDb({ upTo: '0013' })
  try {
    const u = await old.createUser()
    const farm = (
      await old.asUser(u, (tx) =>
        tx.query<{ id: string }>(
          `insert into farms(name, latitude, longitude, acreage) values ('F', 10.5, 76.2, 2) returning id`,
        ),
      )
    ).rows[0].id
    await old.asUser(u, (tx) =>
      tx.query(
        `insert into fertilizer_applications(farm_id, date, fertilizer_id, quantity_kg)
         select $1, '2026-01-01', id, 50 from fertilizer_master where name = 'Urea'`,
        [farm],
      ),
    )
    await old.applyMigration('0014')
    const r = (await old.db.query<Row>('select * from fertilizer_applications')).rows[0]
    expect(Number(r.n_pct)).toBe(46)
    expect(Number(r.p_pct)).toBe(0)
    expect(r.cost).toBeNull()
    expect(r.expense_id).toBeNull()
    const n = (await old.db.query<Row>('select n_kg, unit from fertilizer_npk')).rows[0]
    expect(Number(n.n_kg)).toBe(23)
    expect(n.unit).toBe('kg')
  } finally {
    await old.close()
  }
})

const MSG = 'this expense comes from the fertilizer log — delete the application instead'

test('cross-user: cannot link another user expense, so farm delete cannot remove it', async () => {
  const a = await t.createUser()
  const b = await t.createUser()
  const fa = await mkFarm(a)
  const fb = await mkFarm(b)
  await save(b, fb, await fid('Aatan'), { loads: 1, price: 100 })
  const victim = (await expenses()).rows[0].id as string
  const urea = await fid('Urea')
  await expect(
    t.asUser(a, (tx) =>
      tx.query(
        `insert into fertilizer_applications(farm_id, date, fertilizer_id, quantity_kg, cost, expense_id)
         values ($1, '2026-03-01', $2, 10, 100, $3)`,
        [fa, urea, victim],
      ),
    ),
  ).rejects.toThrow()
  await t.asUser(a, (tx) => tx.query('delete from farms where id = $1', [fa]))
  expect((await expenses()).rows).toHaveLength(1)
})

test('applications cannot be updated', async () => {
  const u = await t.createUser()
  const farm = await mkFarm(u)
  const a = await save(u, farm, await fid('Aatan'), { loads: 1, price: 100 })
  // no update policy (and no update grant in production): rows are never touched
  const r1 = await t
    .asUser(u, (tx) => tx.query('update fertilizer_applications set expense_id = null where id = $1', [a]))
    .catch(() => ({ rowCount: 0 }))
  const r2 = await t
    .asUser(u, (tx) => tx.query('update fertilizer_applications set cost = 1 where id = $1', [a]))
    .catch(() => ({ rowCount: 0 }))
  expect(r1.rowCount).toBe(0)
  expect(r2.rowCount).toBe(0)
  const row = (await t.db.query<Row>('select cost, expense_id from fertilizer_applications where id = $1', [a])).rows[0]
  expect(Number(row.cost)).toBe(100)
  expect(row.expense_id).not.toBeNull()
})

test('direct insert with mismatched cost or expense is rejected', async () => {
  const u = await t.createUser()
  const farm = await mkFarm(u)
  const urea = await fid('Urea')
  const ins = (cost: number | null, exp: string | null) =>
    t.asUser(u, (tx) =>
      tx.query(
        `insert into fertilizer_applications(farm_id, date, fertilizer_id, quantity_kg, cost, expense_id)
         values ($1, '2026-03-01', $2, 10, $3, $4)`,
        [farm, urea, cost, exp],
      ),
    )
  await expect(ins(500, null)).rejects.toThrow('needs its linked expense')
  const a = await save(u, farm, await fid('Aatan'), { loads: 1, price: 100 })
  const exp = (await t.db.query<Row>('select expense_id from fertilizer_applications where id = $1', [a])).rows[0]
    .expense_id as string
  await expect(ins(100, exp)).rejects.toThrow('does not match')
  await expect(ins(null, null)).resolves.toBeDefined()
})

test('direct insert ignores client NPK %', async () => {
  const u = await t.createUser()
  const farm = await mkFarm(u)
  await t.asUser(u, (tx) =>
    tx.query(
      `insert into fertilizer_applications(farm_id, date, fertilizer_id, quantity_kg, n_pct, p_pct, k_pct)
       select $1, '2026-03-01', id, 10, 99, 99, 99 from fertilizer_master where name = 'Urea'`,
      [farm],
    ),
  )
  const r = (await t.db.query<Row>('select n_pct, p_pct, k_pct from fertilizer_applications')).rows[0]
  expect([Number(r.n_pct), Number(r.p_pct), Number(r.k_pct)]).toEqual([46, 0, 0])
})

test('shares of a linked expense cannot be inserted or deleted directly', async () => {
  const u = await t.createUser()
  const farm = await mkFarm(u)
  const farm2 = await mkFarm(u, 'G')
  await save(u, farm, await fid('Aatan'), { loads: 1, price: 100 })
  const exp = (await expenses()).rows[0].id as string
  await expect(t.asUser(u, (tx) => tx.query('delete from expense_shares'))).rejects.toThrow(MSG)
  await expect(
    t.asUser(u, (tx) =>
      tx.query('insert into expense_shares(expense_id, farm_id, amount) values ($1, $2, 1)', [exp, farm2]),
    ),
  ).rejects.toThrow(MSG)
  expect((await shares()).rows).toHaveLength(1)
})

test('load type at price 0 gives cost 0 and no expense', async () => {
  const u = await t.createUser()
  const farm = await mkFarm(u)
  const a = await save(u, farm, await fid('Aatan'), { loads: 2, price: 0 })
  expect((await expenses()).rows).toHaveLength(0)
  const r = (await t.db.query<Row>('select cost, expense_id from fertilizer_applications where id = $1', [a])).rows[0]
  expect(Number(r.cost)).toBe(0)
  expect(r.expense_id).toBeNull()
})

test('an expense can be linked by only one application', async () => {
  const u = await t.createUser()
  const farm = await mkFarm(u)
  const fert = await fid('Aatan')
  await save(u, farm, fert, { loads: 1, price: 100 })
  const exp = (await expenses()).rows[0].id as string
  await expect(
    t.asService(async (tx) => {
      // bypass the matching trigger so the unique index itself is exercised
      await tx.query(`set local session_replication_role = replica`)
      await tx.query(
        `insert into fertilizer_applications(farm_id, date, fertilizer_id, quantity_kg, n_pct, p_pct, k_pct, cost, expense_id)
         values ($1, '2026-03-02', $2, 10, 0, 0, 0, 100, $3)`,
        [farm, fert, exp],
      )
    }),
  ).rejects.toThrow(/unique|duplicate/i)
})
