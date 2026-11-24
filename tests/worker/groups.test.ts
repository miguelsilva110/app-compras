import { eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { groupMembers, groups, users } from '../../src/worker/db/schema'
import { ensureGroup } from '../../src/worker/groups'
import type { Snapshot } from '../../src/shared/types'
import { applyMigrations, clientFor, createSession, db, resetDatabase, USER_A, USER_B } from './helpers'

beforeAll(applyMigrations)

beforeEach(resetDatabase)

describe('ensureGroup', () => {
  it('ensureGroup cria o grupo e a pertença', async () => {
    await db.insert(users).values({ id: 'u-eg', email: 'eg@example.com', name: 'Eg' })

    const result = await ensureGroup(db, 'u-eg')

    expect(result).toEqual({ groupId: 'g_u-eg', created: true })
    const groupRows = await db.select().from(groups)
    expect(groupRows).toHaveLength(1)
    expect(groupRows[0]?.id).toBe('g_u-eg')
    const members = await db.select().from(groupMembers)
    expect(members).toHaveLength(1)
    expect(members[0]).toMatchObject({ groupId: 'g_u-eg', userId: 'u-eg', role: 'owner' })
  })

  it('ensureGroup é idempotente', async () => {
    await db.insert(users).values({ id: 'u-id', email: 'id@example.com', name: 'Id' })
    await ensureGroup(db, 'u-id')

    const again = await ensureGroup(db, 'u-id')

    expect(again).toEqual({ groupId: 'g_u-id', created: false })
    expect(await db.select().from(groups)).toHaveLength(1)
    expect(await db.select().from(groupMembers)).toHaveLength(1)
  })
})

describe('grupos e sessões', () => {
  it('o login cria o grupo do utilizador', async () => {
    await createSession(USER_A)

    const [user] = await db.select().from(users).where(eq(users.email, USER_A.email))
    const members = await db.select().from(groupMembers).where(eq(groupMembers.userId, user!.id))
    expect(members).toHaveLength(1)
    expect(members[0]?.groupId).toBe(`g_${user!.id}`)
    expect(await db.select().from(groups).where(eq(groups.id, `g_${user!.id}`))).toHaveLength(1)
  })

  it('um utilizador sem pertença recebe o grupo no pedido seguinte', async () => {
    const a = clientFor(await createSession(USER_A))
    await db.delete(groupMembers)
    await db.delete(groups)

    const res = await a.get('/api/snapshot')

    expect(res.status).toBe(200)
    expect(await db.select().from(groupMembers)).toHaveLength(1)
  })

  it('dados de um grupo não aparecem a outro', async () => {
    const a = clientFor(await createSession(USER_A))
    const b = clientFor(await createSession(USER_B))
    const storeRes = await a.post('/api/stores', { name: 'Continente' })
    expect(storeRes.status).toBe(201)
    const productRes = await a.post('/api/products', { name: 'Arroz', kind: 'weight' })
    expect(productRes.status).toBe(201)
    const product = (await productRes.json()) as { id: string }

    const snapshot = (await (await b.get('/api/snapshot')).json()) as Snapshot
    expect(snapshot.stores).toEqual([])
    expect(snapshot.products).toEqual([])

    const patch = await b.patch(`/api/products/${product.id}`, { name: 'Massa' })
    expect(patch.status).toBe(404)
  })
})
