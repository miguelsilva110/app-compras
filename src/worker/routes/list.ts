import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { listItemInput } from '../../shared/schemas'
import type { ListItem } from '../../shared/types'
import type { AppBindings } from '../auth'
import { groupList } from '../../shared/compare'
import { listItems, products, purchases, stores } from '../db/schema'
import { loadSnapshot } from './snapshot'
import { fail, getDb, NOT_FOUND, OK, parseInput, readJson, requireOwned } from './http'

const checkoutInput = z.object({ storeId: z.string().min(1).optional() })
// O D1 aceita no máximo 100 parâmetros por instrução; cada compra usa 10.
const PURCHASE_CHUNK = 9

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

  routes.post('/checkout', async (c) => {
    const input = parseInput(checkoutInput, await readJson(c))
    const db = getDb(c)
    const groupId = c.get('groupId')
    if (input.storeId) await requireOwned(db, stores, groupId, input.storeId, { status: 400, message: 'Loja inválida.' })

    const snapshot = await loadSnapshot(db, groupId)
    const entries = groupList(snapshot, input.storeId ?? null)
      .flatMap((group) => group.items)
      .filter((entry) => entry.item.bought)
    if (entries.length === 0) fail(400, 'Não há itens comprados.')

    const storeNames = new Map(snapshot.stores.map((store) => [store.id, store.name]))
    const tripId = crypto.randomUUID()
    const boughtAt = new Date().toISOString()
    const rows = entries.map(({ item, product, offer }) => ({
      id: crypto.randomUUID(),
      groupId,
      tripId,
      productId: product.id,
      productName: product.name,
      storeId: offer?.storeId ?? null,
      storeName: offer ? (storeNames.get(offer.storeId) ?? null) : null,
      qty: item.qty,
      unitPriceCents: offer?.priceMode === 'pack' ? offer.priceCents : null,
      boughtAt,
    }))
    const inserts = []
    for (let i = 0; i < rows.length; i += PURCHASE_CHUNK) {
      inserts.push(db.insert(purchases).values(rows.slice(i, i + PURCHASE_CHUNK)))
    }
    const [first, ...others] = inserts
    await db.batch([
      first!,
      ...others,
      db.delete(listItems).where(and(eq(listItems.groupId, groupId), eq(listItems.bought, true))),
    ])
    return c.json({ ...OK, tripId, recorded: rows.length })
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
