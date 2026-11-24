import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { listItemInput } from '../../shared/schemas'
import type { ListItem } from '../../shared/types'
import type { AppBindings } from '../auth'
import { listItems, products } from '../db/schema'
import { fail, getDb, NOT_FOUND, OK, parseInput, readJson, requireOwned } from './http'

const listItemPatch = listItemInput
  .pick({ qty: true, bought: true })
  .partial()
  .refine((p) => p.qty !== undefined || p.bought !== undefined, { message: 'Indique o que alterar.' })

type ListRow = typeof listItems.$inferSelect

const toListItem = (row: ListRow): ListItem => ({
  id: row.id,
  productId: row.productId,
  qty: row.qty,
  bought: row.bought,
})

export function listRoutes() {
  const routes = new Hono<AppBindings>()

  routes.post('/', async (c) => {
    const input = parseInput(listItemInput, await readJson(c))
    const db = getDb(c)
    const groupId = c.get('groupId')
    await requireOwned(db, products, groupId, input.productId, { status: 400, message: 'Produto inválido.' })
    const item: ListItem = {
      id: crypto.randomUUID(),
      productId: input.productId,
      qty: input.qty,
      bought: input.bought ?? false,
    }
    await db.insert(listItems).values({ ...item, userId: c.get('user').id, groupId })
    return c.json(item, 201)
  })

  routes.delete('/bought', async (c) => {
    const removed = await getDb(c)
      .delete(listItems)
      .where(and(eq(listItems.groupId, c.get('groupId')), eq(listItems.bought, true)))
      .returning({ id: listItems.id })
    return c.json({ ...OK, removed: removed.length })
  })

  routes.patch('/:id', async (c) => {
    const patch = parseInput(listItemPatch, await readJson(c))
    const [row] = await getDb(c)
      .update(listItems)
      .set(patch)
      .where(and(eq(listItems.id, c.req.param('id')), eq(listItems.groupId, c.get('groupId'))))
      .returning()
    if (!row) fail(NOT_FOUND.status, NOT_FOUND.message)
    return c.json(toListItem(row))
  })

  routes.delete('/:id', async (c) => {
    const [row] = await getDb(c)
      .delete(listItems)
      .where(and(eq(listItems.id, c.req.param('id')), eq(listItems.groupId, c.get('groupId'))))
      .returning({ id: listItems.id })
    if (!row) fail(NOT_FOUND.status, NOT_FOUND.message)
    return c.json(OK)
  })

  return routes
}
