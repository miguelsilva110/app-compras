import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrationFile, applyMigrationsUpTo } from './helpers'

const DEFAULTS = [
  { name: 'Laticínios', emoji: '🥛' },
  { name: 'Proteínas', emoji: '🥩' },
  { name: 'Fruta e legumes', emoji: '🥦' },
  { name: 'Cereais e massas', emoji: '🍝' },
  { name: 'Bebidas', emoji: '🥤' },
  { name: 'Casa e higiene', emoji: '🧴' },
]

describe('migração 0003_categories', () => {
  it('a migração dá as seis categorias a grupos que já existiam', async () => {
    await applyMigrationsUpTo('0002_groups.sql')
    await env.DB.prepare("INSERT INTO users (id, email, name) VALUES ('u-mig', 'mig@example.com', 'Mig')").run()
    await env.DB.prepare("INSERT INTO groups (id, name, created_at) VALUES ('g_u-mig', 'Mig', '2026-11-24T00:00:00.000Z')").run()
    await env.DB.prepare(
      "INSERT INTO products (id, user_id, group_id, name, kind) VALUES ('p-mig', 'u-mig', 'g_u-mig', 'Arroz', 'weight')",
    ).run()

    await applyMigrationFile('0003_categories.sql')

    const { results } = await env.DB.prepare(
      "SELECT id, name, emoji FROM categories WHERE group_id = 'g_u-mig' ORDER BY id",
    ).all<{ id: string; name: string; emoji: string }>()
    expect(results.map(({ name, emoji }) => ({ name, emoji }))).toEqual(DEFAULTS)
    expect(results.map((r) => r.id)).toEqual(DEFAULTS.map((_, i) => `c_g_u-mig_${i + 1}`))
    const product = await env.DB.prepare("SELECT category_id, emoji FROM products WHERE id = 'p-mig'").first()
    expect(product).toEqual({ category_id: null, emoji: null })
  })
})
