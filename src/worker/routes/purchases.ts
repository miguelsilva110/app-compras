import { and, desc, eq, gt, inArray, lt, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import type { PurchaseItem, PurchaseTrip } from '../../shared/types'
import type { AppBindings } from '../auth'
import { purchaseItemPatch, restoreTripInput } from '../../shared/schemas'
import { summarizeSpending } from '../../shared/summary'
import { categories, listItems, products, purchases, stores } from '../db/schema'
import { fail, getDb, NOT_FOUND, OK, parseInput, readJson, requireOwned } from './http'

const query = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  before: z.string().min(1).optional(),
})

export function purchasesRoutes() {
  const routes = new Hono<AppBindings>()

  routes.get('/', async (c) => {
    const { limit, before } = parseInput(query, c.req.query())
    const db = getDb(c)
    const groupId = c.get('groupId')

    const boughtAt = sql<string>`max(${purchases.boughtAt})`
    const tripRows = await db
      .select({ tripId: purchases.tripId, boughtAt })
      .from(purchases)
      .where(and(eq(purchases.groupId, groupId), before ? lt(purchases.boughtAt, before) : undefined))
      .groupBy(purchases.tripId)
      .orderBy(desc(boughtAt))
      .limit(limit + 1)
    const hasMore = tripRows.length > limit
    const page = tripRows.slice(0, limit)
    if (page.length === 0) return c.json({ trips: [], nextBefore: null })

    const rows = await db
      .select()
      .from(purchases)
      .where(and(eq(purchases.groupId, groupId), inArray(purchases.tripId, page.map((t) => t.tripId))))
      .orderBy(desc(purchases.boughtAt), purchases.id)

    const trips: PurchaseTrip[] = page.map(({ tripId, boughtAt: at }) => {
      const items: PurchaseItem[] = rows
        .filter((r) => r.tripId === tripId)
        .map((r) => ({
          id: r.id,
          productId: r.productId,
          productName: r.productName,
          storeId: r.storeId,
          storeName: r.storeName,
          qty: r.qty,
          unitPriceCents: r.unitPriceCents,
        }))
      return {
        id: tripId,
        boughtAt: at,
        storeNames: [...new Set(items.flatMap((i) => (i.storeName ? [i.storeName] : [])))].sort((a, b) => a.localeCompare(b, 'pt')),
        totalCents: items.reduce((sum, i) => sum + (i.unitPriceCents === null ? 0 : Math.round(i.qty * i.unitPriceCents)), 0),
        unpricedCount: items.filter((i) => i.unitPriceCents === null).length,
        items,
      }
    })
    return c.json({ trips, nextBefore: hasMore ? (page[page.length - 1]?.boughtAt ?? null) : null })
  })

  routes.get('/summary', async (c) => {
    const db = getDb(c)
    const groupId = c.get('groupId')
    const since = new Date()
    since.setUTCMonth(since.getUTCMonth() - 12)
    const rows = await db
      .select({
        tripId: purchases.tripId,
        boughtAt: purchases.boughtAt,
        qty: purchases.qty,
        unitPriceCents: purchases.unitPriceCents,
        storeName: purchases.storeName,
        categoryName: categories.name,
      })
      .from(purchases)
      .leftJoin(products, eq(products.id, purchases.productId))
      .leftJoin(categories, eq(categories.id, products.categoryId))
      .where(and(eq(purchases.groupId, groupId), gt(purchases.boughtAt, since.toISOString())))
      .limit(20000)
    return c.json({ months: summarizeSpending(rows) })
  })

  routes.post('/trips/:tripId/restore', async (c) => {
    const { bought = false } = parseInput(restoreTripInput, await readJson(c))
    const db = getDb(c)
    const groupId = c.get('groupId')
    const tripId = c.req.param('tripId')
    const rows = await db.select().from(purchases).where(and(eq(purchases.groupId, groupId), eq(purchases.tripId, tripId)))
    if (rows.length === 0) fail(NOT_FOUND.status, NOT_FOUND.message)

    const current = await db.select().from(listItems).where(eq(listItems.groupId, groupId))
    const byProduct = new Map(current.map((item) => [item.productId, item]))
    const statements = []
    let restored = 0
    for (const row of rows) {
      if (row.productId === null) continue
      const existing = byProduct.get(row.productId)
      if (existing) {
        statements.push(db.update(listItems).set({ qty: existing.qty + row.qty }).where(eq(listItems.id, existing.id)))
        existing.qty += row.qty
      } else {
        const item = { id: crypto.randomUUID(), userId: c.get('user').id, groupId, productId: row.productId, qty: row.qty, bought }
        statements.push(db.insert(listItems).values(item))
        byProduct.set(row.productId, { ...item } as (typeof current)[number])
      }
      restored += 1
    }
    const [first, ...others] = [...statements, db.delete(purchases).where(and(eq(purchases.groupId, groupId), eq(purchases.tripId, tripId)))]
    await db.batch([first!, ...others])
    return c.json({ ...OK, restored, skipped: rows.length - restored })
  })

  routes.delete('/trips/:tripId', async (c) => {
    const rows = await getDb(c)
      .delete(purchases)
      .where(and(eq(purchases.groupId, c.get('groupId')), eq(purchases.tripId, c.req.param('tripId'))))
      .returning({ id: purchases.id })
    if (rows.length === 0) fail(NOT_FOUND.status, NOT_FOUND.message)
    return c.json(OK)
  })

  routes.patch('/items/:id', async (c) => {
    const patch = parseInput(purchaseItemPatch, await readJson(c))
    const db = getDb(c)
    const groupId = c.get('groupId')
    const [row] = await db.select({ id: purchases.id }).from(purchases).where(and(eq(purchases.id, c.req.param('id')), eq(purchases.groupId, groupId)))
    if (!row) fail(NOT_FOUND.status, NOT_FOUND.message)
    const set: Partial<typeof purchases.$inferInsert> = {}
    if (patch.storeId !== undefined) {
      if (patch.storeId === null) Object.assign(set, { storeId: null, storeName: null })
      else {
        const store = await requireOwned(db, stores, groupId, patch.storeId, { status: 400, message: 'Loja inválida.' })
        Object.assign(set, { storeId: store.id, storeName: store.name })
      }
    }
    if (patch.price !== undefined) set.unitPriceCents = patch.price
    if (patch.qty !== undefined) set.qty = patch.qty
    if (Object.keys(set).length === 0) return c.json(OK)
    await db.update(purchases).set(set).where(and(eq(purchases.id, row.id), eq(purchases.groupId, groupId)))
    return c.json(OK)
  })

  routes.delete('/items/:id', async (c) => {
    const rows = await getDb(c)
      .delete(purchases)
      .where(and(eq(purchases.id, c.req.param('id')), eq(purchases.groupId, c.get('groupId'))))
      .returning({ id: purchases.id })
    if (rows.length === 0) fail(NOT_FOUND.status, NOT_FOUND.message)
    return c.json(OK)
  })

  return routes
}
