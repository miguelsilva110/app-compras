import { and, eq, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { normalizeName } from '../../shared/names'
import { productInput } from '../../shared/schemas'
import type { Product } from '../../shared/types'
import type { AppBindings } from '../auth'
import { choices, listItems, offers, priceHistory, productPhotos, products, purchases } from '../db/schema'
import type { BatchItem } from 'drizzle-orm/batch'
import type { Db } from './http'
import { assertCategoryInGroup } from './categories'
import { fail, getDb, NOT_FOUND, OK, parseInput, readJson, requireOwned } from './http'

async function assertNameFree(db: Db, groupId: string, name: string, exceptId?: string) {
  const rows = await db.select({ id: products.id, name: products.name }).from(products).where(eq(products.groupId, groupId))
  const wanted = normalizeName(name)
  if (rows.some((row) => row.id !== exceptId && normalizeName(row.name) === wanted)) {
    fail(409, 'Já existe um produto com esse nome. Junte-os em vez de criar outro.')
  }
}

const mergeInput = z.object({ intoId: z.string({ error: 'Escolha o produto de destino.' }).min(1, 'Escolha o produto de destino.') })

const productPatch = productInput
  .partial()
  .refine((p) => [p.name, p.kind, p.categoryId, p.emoji].some((value) => value !== undefined), {
    message: 'Indique o que alterar.',
  })

export function productsRoutes() {
  const routes = new Hono<AppBindings>()

  routes.post('/', async (c) => {
    const input = parseInput(productInput, await readJson(c))
    const db = getDb(c)
    const groupId = c.get('groupId')
    await assertNameFree(db, groupId, input.name)
    if (input.categoryId) await assertCategoryInGroup(db, groupId, input.categoryId)
    const product: Product = {
      id: crypto.randomUUID(),
      name: input.name,
      kind: input.kind,
      categoryId: input.categoryId ?? null,
      emoji: input.emoji ?? null,
    }
    await db.insert(products).values({ ...product, userId: c.get('user').id, groupId })
    return c.json(product, 201)
  })

  routes.patch('/:id', async (c) => {
    const patch = parseInput(productPatch, await readJson(c))
    const db = getDb(c)
    const groupId = c.get('groupId')
    const current = await requireOwned(db, products, groupId, c.req.param('id'), NOT_FOUND)

    if (patch.name !== undefined) await assertNameFree(db, groupId, patch.name, current.id)
    if (patch.categoryId) await assertCategoryInGroup(db, groupId, patch.categoryId)

    if (patch.kind !== undefined && patch.kind !== current.kind) {
      const [existing] = await db
        .select({ id: offers.id })
        .from(offers)
        .where(and(eq(offers.productId, current.id), eq(offers.groupId, groupId)))
        .limit(1)
      if (existing) fail(400, 'Não é possível mudar o tipo de um produto que já tem ofertas.')
    }

    const [row] = await db
      .update(products)
      .set({
        name: patch.name ?? current.name,
        kind: patch.kind ?? current.kind,
        categoryId: patch.categoryId === undefined ? current.categoryId : patch.categoryId,
        emoji: patch.emoji === undefined ? current.emoji : patch.emoji,
      })
      .where(and(eq(products.id, current.id), eq(products.groupId, groupId)))
      .returning({
        id: products.id,
        name: products.name,
        kind: products.kind,
        categoryId: products.categoryId,
        emoji: products.emoji,
      })
    if (!row) fail(NOT_FOUND.status, NOT_FOUND.message)
    return c.json(row satisfies Product)
  })

  routes.post('/:id/merge', async (c) => {
    const { intoId } = parseInput(mergeInput, await readJson(c))
    const db = getDb(c)
    const groupId = c.get('groupId')
    const source = await requireOwned(db, products, groupId, c.req.param('id'), NOT_FOUND)
    if (intoId === source.id) fail(400, 'Escolha outro produto para juntar.')
    const target = await requireOwned(db, products, groupId, intoId, { status: 400, message: 'Produto de destino inválido.' })
    if (target.kind !== source.kind) fail(400, 'Só é possível juntar produtos do mesmo tipo.')

    const [srcOffers, dstOffers, srcChoice, dstChoice, srcItems, dstItems] = await Promise.all([
      db.select().from(offers).where(and(eq(offers.groupId, groupId), eq(offers.productId, source.id))),
      db.select().from(offers).where(and(eq(offers.groupId, groupId), eq(offers.productId, target.id))),
      db.select().from(choices).where(and(eq(choices.groupId, groupId), eq(choices.productId, source.id))),
      db.select().from(choices).where(and(eq(choices.groupId, groupId), eq(choices.productId, target.id))),
      db.select().from(listItems).where(and(eq(listItems.groupId, groupId), eq(listItems.productId, source.id))).orderBy(sql`rowid`),
      db.select().from(listItems).where(and(eq(listItems.groupId, groupId), eq(listItems.productId, target.id))).orderBy(sql`rowid`),
    ])

    const keyOf = (o: { storeId: string; brandNorm: string; packQtyBase: number }) => `${o.storeId}|${o.brandNorm}|${o.packQtyBase}`
    const dstByKey = new Map(dstOffers.map((o) => [keyOf(o), o]))
    const ops: BatchItem<'sqlite'>[] = []
    let movedOffers = 0
    let mergedOffers = 0
    const moves: string[] = []

    for (const offer of srcOffers) {
      const clash = dstByKey.get(keyOf(offer))
      if (!clash) {
        moves.push(offer.id)
        movedOffers++
        continue
      }
      mergedOffers++
      const sourceWins = offer.updatedAt > clash.updatedAt
      const winner = sourceWins ? offer : clash
      const loser = sourceWins ? clash : offer
      ops.push(
        db.update(priceHistory).set({ offerId: winner.id }).where(eq(priceHistory.offerId, loser.id)),
        db.update(choices).set({ offerId: winner.id }).where(eq(choices.offerId, loser.id)),
        db.delete(offers).where(eq(offers.id, loser.id)),
      )
      if (sourceWins) {
        moves.push(offer.id)
        movedOffers++
      }
    }
    for (const id of moves) ops.push(db.update(offers).set({ productId: target.id }).where(eq(offers.id, id)))

    if (srcChoice.length > 0 && dstChoice.length === 0) {
      ops.push(db.update(choices).set({ productId: target.id }).where(and(eq(choices.groupId, groupId), eq(choices.productId, source.id))))
    }

    let keeper = dstItems[0] ? { id: dstItems[0].id, qty: dstItems[0].qty, bought: dstItems[0].bought } : null
    let combined = false
    for (const item of srcItems) {
      if (!keeper) {
        keeper = { id: item.id, qty: item.qty, bought: item.bought }
        ops.push(db.update(listItems).set({ productId: target.id }).where(eq(listItems.id, item.id)))
      } else {
        keeper = { ...keeper, qty: keeper.qty + item.qty, bought: keeper.bought && item.bought }
        combined = true
        ops.push(db.delete(listItems).where(eq(listItems.id, item.id)))
      }
    }
    if (combined && keeper) {
      ops.push(db.update(listItems).set({ qty: keeper.qty, bought: keeper.bought }).where(eq(listItems.id, keeper.id)))
    }

    const [srcPhoto] = await db.select({ id: productPhotos.productId }).from(productPhotos).where(eq(productPhotos.productId, source.id))
    const [dstPhoto] = await db.select({ id: productPhotos.productId }).from(productPhotos).where(eq(productPhotos.productId, target.id))
    if (srcPhoto && !dstPhoto) ops.push(db.update(productPhotos).set({ productId: target.id }).where(eq(productPhotos.productId, source.id)))

    ops.push(
      db.update(purchases).set({ productId: target.id }).where(and(eq(purchases.groupId, groupId), eq(purchases.productId, source.id))),
      db.delete(products).where(and(eq(products.id, source.id), eq(products.groupId, groupId))),
    )
    const [first, ...rest] = ops
    await db.batch([first!, ...rest])
    return c.json({ ...OK, movedOffers, mergedOffers, movedItems: srcItems.length })
  })

  routes.delete('/:id', async (c) => {
    const [row] = await getDb(c)
      .delete(products)
      .where(and(eq(products.id, c.req.param('id')), eq(products.groupId, c.get('groupId'))))
      .returning({ id: products.id })
    if (!row) fail(NOT_FOUND.status, NOT_FOUND.message)
    return c.json(OK)
  })

  return routes
}
