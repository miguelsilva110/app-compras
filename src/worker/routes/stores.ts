import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { storeDiscountInput, storeInput } from '../../shared/schemas'
import type { Store } from '../../shared/types'
import type { AppBindings } from '../auth'
import { stores } from '../db/schema'
import { fail, getDb, NOT_FOUND, OK, parseInput, readJson } from './http'

export function storesRoutes() {
  const routes = new Hono<AppBindings>()

  routes.post('/', async (c) => {
    const input = parseInput(storeInput, await readJson(c))
    const store: Store = { id: crypto.randomUUID(), name: input.name }
    await getDb(c).insert(stores).values({ ...store, userId: c.get('user').id, groupId: c.get('groupId') })
    return c.json(store, 201)
  })

  routes.patch('/:id', async (c) => {
    const input = parseInput(storeInput, await readJson(c))
    const [row] = await getDb(c)
      .update(stores)
      .set({ name: input.name })
      .where(and(eq(stores.id, c.req.param('id')), eq(stores.groupId, c.get('groupId'))))
      .returning({ id: stores.id, name: stores.name })
    if (!row) fail(NOT_FOUND.status, NOT_FOUND.message)
    return c.json(row satisfies Store)
  })

  routes.put('/:id/discount', async (c) => {
    const input = parseInput(storeDiscountInput, await readJson(c))
    const [row] = await getDb(c)
      .update(stores)
      .set({ discountPercent: input.percent, discountUntil: input.percent === null ? null : (input.until ?? null), discountNote: input.percent === null ? '' : (input.note ?? '') })
      .where(and(eq(stores.id, c.req.param('id')), eq(stores.groupId, c.get('groupId'))))
      .returning({ id: stores.id })
    if (!row) fail(NOT_FOUND.status, NOT_FOUND.message)
    return c.json(OK)
  })

  routes.delete('/:id', async (c) => {
    const [row] = await getDb(c)
      .delete(stores)
      .where(and(eq(stores.id, c.req.param('id')), eq(stores.groupId, c.get('groupId'))))
      .returning({ id: stores.id })
    if (!row) fail(NOT_FOUND.status, NOT_FOUND.message)
    return c.json(OK)
  })

  return routes
}
