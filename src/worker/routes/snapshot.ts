import { asc, eq, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import type { Snapshot } from '../../shared/types'
import type { AppBindings } from '../auth'
import { categories, choices, listItems, offers, productPhotos, products, stores } from '../db/schema'
import { getDb } from './http'
import type { Db } from './http'
import { toOffer } from './offers'

export async function loadSnapshot(db: Db, groupId: string): Promise<Snapshot> {
  const [storeRows, categoryRows, productRows, offerRows, choiceRows, itemRows] = await db.batch([
    db
      .select({ id: stores.id, name: stores.name, percent: stores.discountPercent, until: stores.discountUntil, note: stores.discountNote })
      .from(stores)
      .where(eq(stores.groupId, groupId))
      .orderBy(sql`lower(${stores.name})`, asc(stores.id)),
    db
      .select({ id: categories.id, name: categories.name, emoji: categories.emoji })
      .from(categories)
      .where(eq(categories.groupId, groupId))
      .orderBy(sql`lower(${categories.name})`, asc(categories.id)),
    db
      .select({
        id: products.id,
        name: products.name,
        kind: products.kind,
        categoryId: products.categoryId,
        emoji: products.emoji,
        photoVersion: productPhotos.updatedAt,
      })
      .from(products)
      .leftJoin(productPhotos, eq(productPhotos.productId, products.id))
      .where(eq(products.groupId, groupId))
      .orderBy(sql`lower(${products.name})`, asc(products.id)),
    db.select().from(offers).where(eq(offers.groupId, groupId)).orderBy(asc(offers.productId), asc(offers.id)),
    db
      .select({ productId: choices.productId, kind: choices.kind, offerId: choices.offerId })
      .from(choices)
      .where(eq(choices.groupId, groupId))
      .orderBy(asc(choices.productId)),
    db
      .select({ id: listItems.id, productId: listItems.productId, qty: listItems.qty, bought: listItems.bought })
      .from(listItems)
      .where(eq(listItems.groupId, groupId))
      .orderBy(sql`rowid`),
  ])

  const snapshot: Snapshot = {
    stores: storeRows.map(({ percent, until, note, ...store }) =>
      percent !== null ? { ...store, discount: { percent, until, note } } : store,
    ),
    categories: categoryRows,
    products: productRows.map(({ photoVersion, ...product }) => (photoVersion ? { ...product, photoVersion } : product)),
    offers: offerRows.map(toOffer),
    choices: choiceRows,
    listItems: itemRows,
  }
  return snapshot
}

export function snapshotRoutes() {
  const routes = new Hono<AppBindings>()

  routes.get('/', async (c) => c.json(await loadSnapshot(getDb(c), c.get('groupId'))))

  return routes
}
