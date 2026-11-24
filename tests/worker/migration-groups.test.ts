import { env } from 'cloudflare:workers'
import { beforeAll, describe, expect, it } from 'vitest'
import { applyMigrationFile, applyMigrationsUpTo } from './helpers'

const run = (sql: string, ...values: unknown[]) => env.DB.prepare(sql).bind(...values).run()

beforeAll(async () => {
  await applyMigrationsUpTo('0001_ai_settings.sql')
  await run("INSERT INTO users (id, email, name) VALUES ('u1', 'u1@example.com', 'Ana')")
  await run("INSERT INTO stores (id, user_id, name) VALUES ('s1', 'u1', 'Continente')")
  await run("INSERT INTO products (id, user_id, name, kind) VALUES ('p1', 'u1', 'Arroz', 'weight')")
  await insertOffer('o1', false)
  await run("INSERT INTO choices (user_id, product_id, kind, offer_id) VALUES ('u1', 'p1', 'offer', 'o1')")
  await run("INSERT INTO list_items (id, user_id, product_id, qty, bought) VALUES ('li1', 'u1', 'p1', 2, 0)")
  await applyMigrationFile('0002_groups.sql')
})

function insertOffer(id: string, withGroup: boolean) {
  const columns = withGroup ? 'id, user_id, group_id' : 'id, user_id'
  const values = withGroup ? "?, 'u1', 'g_u1'" : "?, 'u1'"
  return run(
    `INSERT INTO offers (${columns}, product_id, store_id, brand, brand_norm, pack_qty, pack_unit, pack_qty_base,
       price_mode, price_cents, price_per_base_cents, notes, updated_at)
     VALUES (${values}, 'p1', 's1', 'Cigala', 'cigala', 1, 'kg', 1000, 'pack', 199, 0.199, '', '2026-11-24T00:00:00.000Z')`,
    id,
  )
}

describe('migração 0002_groups', () => {
  it('a migração de grupos preenche group_id nos dados existentes', async () => {
    const group = await env.DB.prepare("SELECT id FROM groups WHERE id = 'g_u1'").first()
    expect(group).not.toBeNull()
    const member = await env.DB.prepare(
      "SELECT role FROM group_members WHERE group_id = 'g_u1' AND user_id = 'u1'",
    ).first<{ role: string }>()
    expect(member?.role).toBe('owner')

    for (const table of ['stores', 'products', 'offers', 'choices', 'list_items']) {
      const { results } = await env.DB.prepare(`SELECT group_id FROM ${table}`).all<{ group_id: string }>()
      expect(results, table).toHaveLength(1)
      expect(results[0]?.group_id, table).toBe('g_u1')
    }

    await expect(insertOffer('o2', true)).rejects.toThrow()
  })
})
