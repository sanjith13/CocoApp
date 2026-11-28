import type { Transaction } from '@electric-sql/pglite'
import { createTestDb, type TestDb } from './harness'

let t: TestDb
beforeEach(async () => {
  t = await createTestDb()
})
afterEach(async () => {
  await t.close()
})

const addExpense = (tx: Transaction, farm: string, category: string, amount: number) =>
  tx.query(`select save_expense('2026-03-01', $1, $2, null, $3::jsonb)`, [
    category,
    amount,
    JSON.stringify([{ farm_id: farm, amount }]),
  ])

async function farmFor(u: string) {
  const r = await t.asUser(u, (tx) =>
    tx.query<{ id: string }>(`insert into farms(name, latitude, longitude, acreage) values ('F', 10.5, 76.2, 2) returning id`),
  )
  return r.rows[0].id
}

test('expenses are private to the farm owner and validated', async () => {
  const u = await t.createUser()
  const other = await t.createUser()
  const farm = await farmFor(u)
  await t.asUser(u, (tx) =>
    addExpense(tx, farm, 'labour', 1500),
  )
  expect((await t.asUser(u, (tx) => tx.query('select 1 from expenses'))).rows).toHaveLength(1)
  expect((await t.asUser(other, (tx) => tx.query('select 1 from expenses'))).rows).toHaveLength(0)
  await expect(
    t.asUser(other, (tx) =>
      addExpense(tx, farm, 'labour', 10),
    ),
  ).rejects.toThrow()
  await t.asUser(u, (tx) =>
    addExpense(tx, farm, 'tender picking', 10),
  )
  await expect(
    t.asUser(u, (tx) => addExpense(tx, farm, '  ', 10)),
  ).rejects.toThrow()
  await expect(
    t.asUser(u, (tx) => addExpense(tx, farm, 'labour', 0)),
  ).rejects.toThrow()
})

test('deleting a farm deletes its shares', async () => {
  const u = await t.createUser()
  const farm = await farmFor(u)
  await t.asUser(u, (tx) =>
    addExpense(tx, farm, 'other', 5),
  )
  await t.asUser(u, (tx) => tx.query('delete from farms where id = $1', [farm]))
  expect((await t.asService((tx) => tx.query('select 1 from expense_shares'))).rows).toHaveLength(0)
})
