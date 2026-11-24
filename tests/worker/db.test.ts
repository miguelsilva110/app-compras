import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { beforeAll, describe, expect, it } from 'vitest'
import { choices, listItems, offers, products, sessions, stores, users } from '../../src/worker/db/schema'
import { normalizeBrand } from '../../src/shared/units'
import { ensureGroup } from '../../src/worker/groups'
import { applyMigrations } from './helpers'

const db = drizzle(env.DB)

function offerRow(overrides: Partial<typeof offers.$inferInsert> & { id: string }): typeof offers.$inferInsert {
  const brand = overrides.brand ?? 'Pingo Doce'
  const userId = overrides.userId ?? 'u1'
  return {
    userId,
    groupId: `g_${userId}`,
    productId: 'p1',
    storeId: 's1',
    brand,
    brandNorm: normalizeBrand(brand),
    packQty: 1,
    packUnit: 'kg',
    packQtyBase: 1,
    priceMode: 'pack',
    priceCents: 199,
    pricePerBaseCents: 199,
    nutrition: null,
    quality: null,
    notes: '',
    updatedAt: '2026-11-23T00:00:00.000Z',
    ...overrides,
  }
}

async function seedUserData(userId: string) {
  await db.insert(users).values({ id: userId, email: `${userId}@example.com`, name: userId })
  const { groupId } = await ensureGroup(db, userId)
  await db.insert(stores).values({ id: `s-${userId}`, userId, groupId, name: 'Continente' })
  await db.insert(products).values({ id: `p-${userId}`, userId, groupId, name: 'Arroz', kind: 'weight' })
}

beforeAll(applyMigrations)

describe('migrações', () => {
  it('aplica-se e cria todas as tabelas', async () => {
    const { results } = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    ).all<{ name: string }>()
    const names = results.map((r) => r.name)
    for (const table of ['choices', 'group_members', 'groups', 'list_items', 'offers', 'products', 'sessions', 'stores', 'users']) {
      expect(names).toContain(table)
    }
  })
})

describe('índice único de ofertas', () => {
  it('rejeita a mesma chave com a marca em maiúsculas diferentes', async () => {
    await seedUserData('dup')
    const base = { userId: 'dup', productId: 'p-dup', storeId: 's-dup' }
    await db.insert(offers).values(offerRow({ ...base, id: 'o-dup-1', brand: 'Pingo Doce' }))
    await expect(
      db.insert(offers).values(offerRow({ ...base, id: 'o-dup-2', brand: 'PINGO DOCE ' })),
    ).rejects.toThrow()
  })

  it('rejeita a mesma chave em ofertas por unidade base (packQtyBase = 0)', async () => {
    await seedUserData('dup0')
    const base = { userId: 'dup0', productId: 'p-dup0', storeId: 's-dup0', priceMode: 'per_base' as const, packQty: null, packUnit: null, packQtyBase: 0 }
    await db.insert(offers).values(offerRow({ ...base, id: 'o-dup0-1' }))
    await expect(db.insert(offers).values(offerRow({ ...base, id: 'o-dup0-2' }))).rejects.toThrow()
  })

  it('permite a mesma marca com embalagens de tamanhos diferentes', async () => {
    await seedUserData('size')
    const base = { userId: 'size', productId: 'p-size', storeId: 's-size' }
    await db.insert(offers).values(offerRow({ ...base, id: 'o-size-1', packQtyBase: 1 }))
    await db.insert(offers).values(offerRow({ ...base, id: 'o-size-2', packQtyBase: 2 }))
    const rows = await db.select().from(offers).where(eq(offers.userId, 'size'))
    expect(rows).toHaveLength(2)
  })

  it('permite a mesma chave para grupos diferentes', async () => {
    await db.insert(users).values([
      { id: 'ua', email: 'ua@example.com', name: 'ua' },
      { id: 'ub', email: 'ub@example.com', name: 'ub' },
    ])
    await ensureGroup(db, 'ua')
    await ensureGroup(db, 'ub')
    await db.insert(stores).values({ id: 's-shared', userId: 'ua', groupId: 'g_ua', name: 'Continente' })
    await db.insert(products).values({ id: 'p-shared', userId: 'ua', groupId: 'g_ua', name: 'Arroz', kind: 'weight' })
    const sameKey = { productId: 'p-shared', storeId: 's-shared', brand: 'Pingo Doce', packQtyBase: 1 }
    await db.insert(offers).values(offerRow({ ...sameKey, id: 'o-ua', userId: 'ua' }))
    await db.insert(offers).values(offerRow({ ...sameKey, id: 'o-ub', userId: 'ub' }))
    const rows = await db.select().from(offers).where(eq(offers.productId, 'p-shared'))
    expect(rows.map((r) => r.id).sort()).toEqual(['o-ua', 'o-ub'])
  })
})

describe('chaves estrangeiras', () => {
  it('apagar um produto apaga as suas ofertas, escolha e itens da lista', async () => {
    await seedUserData('cp')
    const base = { userId: 'cp', productId: 'p-cp', storeId: 's-cp' }
    await db.insert(offers).values(offerRow({ ...base, id: 'o-cp' }))
    await db.insert(choices).values({ userId: 'cp', groupId: 'g_cp', productId: 'p-cp', kind: 'offer', offerId: 'o-cp' })
    await db.insert(listItems).values({ id: 'li-cp', userId: 'cp', groupId: 'g_cp', productId: 'p-cp', qty: 2, bought: false })

    await db.delete(products).where(eq(products.id, 'p-cp'))

    expect(await db.select().from(offers).where(eq(offers.userId, 'cp'))).toHaveLength(0)
    expect(await db.select().from(choices).where(eq(choices.userId, 'cp'))).toHaveLength(0)
    expect(await db.select().from(listItems).where(eq(listItems.userId, 'cp'))).toHaveLength(0)
    expect(await db.select().from(stores).where(eq(stores.id, 's-cp'))).toHaveLength(1)
  })

  it('apagar uma loja apaga as suas ofertas', async () => {
    await seedUserData('cs')
    await db.insert(offers).values(offerRow({ id: 'o-cs', userId: 'cs', productId: 'p-cs', storeId: 's-cs' }))

    await db.delete(stores).where(eq(stores.id, 's-cs'))

    expect(await db.select().from(offers).where(eq(offers.userId, 'cs'))).toHaveLength(0)
    expect(await db.select().from(products).where(eq(products.id, 'p-cs'))).toHaveLength(1)
  })

  it('apagar uma oferta apaga a escolha que aponta para ela', async () => {
    await seedUserData('co')
    await db.insert(offers).values(offerRow({ id: 'o-co', userId: 'co', productId: 'p-co', storeId: 's-co' }))
    await db.insert(choices).values({ userId: 'co', groupId: 'g_co', productId: 'p-co', kind: 'offer', offerId: 'o-co' })

    await db.delete(offers).where(eq(offers.id, 'o-co'))

    expect(await db.select().from(choices).where(eq(choices.userId, 'co'))).toHaveLength(0)
  })

  it('rejeita oferta com produto inexistente', async () => {
    await seedUserData('fk')
    await expect(
      db.insert(offers).values(offerRow({ id: 'o-fk', userId: 'fk', productId: 'nao-existe', storeId: 's-fk' })),
    ).rejects.toThrow()
  })

  it('apagar um utilizador apaga as suas sessões', async () => {
    await seedUserData('cu')
    await db.insert(sessions).values({ id: 'sess-cu', userId: 'cu', expiresAt: 1_800_000_000_000 })

    await db.delete(users).where(eq(users.id, 'cu'))

    expect(await db.select().from(sessions).where(eq(sessions.userId, 'cu'))).toHaveLength(0)
  })
})
