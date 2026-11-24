import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { productInput } from '../../shared/schemas'
import type { Product } from '../../shared/types'
import type { AppBindings } from '../auth'
import { offers, products } from '../db/schema'
import { assertCategoryInGroup } from './categories'
import { fail, getDb, NOT_FOUND, OK, parseInput, readJson, requireOwned } from './http'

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
    return c.json(row satisfies Product | undefined)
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
