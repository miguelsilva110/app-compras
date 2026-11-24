import { env } from 'cloudflare:workers'
import { beforeAll, describe, expect, it } from 'vitest'
import { applyMigrationFile, applyMigrationsUpTo } from './helpers'

describe('migração do histórico de preços', () => {
  beforeAll(() => applyMigrationsUpTo('0003_categories.sql'))

  it('cria um ponto inicial por oferta existente', async () => {
    const run = (sql: string) => env.DB.prepare(sql).run()
    await run("INSERT INTO users (id, email, name) VALUES ('u1', 'u1@example.com', 'U1')")
    await run("INSERT INTO groups (id, name, created_at) VALUES ('g1', 'G', '2026-01-01T00:00:00.000Z')")
    await run("INSERT INTO stores (id, user_id, group_id, name) VALUES ('s1', 'u1', 'g1', 'Lidl')")
    await run("INSERT INTO products (id, user_id, group_id, name, kind) VALUES ('p1', 'u1', 'g1', 'Leite', 'volume')")
    await run(
      "INSERT INTO offers (id, user_id, group_id, product_id, store_id, brand, brand_norm, pack_qty, pack_unit, pack_qty_base, price_mode, price_cents, price_per_base_cents, notes, updated_at) VALUES ('o1', 'u1', 'g1', 'p1', 's1', 'X', 'x', 1, 'l', 1, 'pack', 95, 95, '', '2026-02-02T10:00:00.000Z')",
    )

    await applyMigrationFile('0004_price_history.sql')

    const row = await env.DB.prepare('SELECT offer_id, group_id, price_cents, price_per_base_cents, recorded_at FROM price_history').first()
    expect(row).toEqual({ offer_id: 'o1', group_id: 'g1', price_cents: 95, price_per_base_cents: 95, recorded_at: '2026-02-02T10:00:00.000Z' })
  })
})
