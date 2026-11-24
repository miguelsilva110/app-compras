import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import type { PurchaseItem, PurchaseTrip } from '../../shared/types'
import type { AppBindings } from '../auth'
import { purchases } from '../db/schema'
import { getDb, parseInput } from './http'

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

  return routes
}
