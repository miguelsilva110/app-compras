import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { productInput } from '../../shared/schemas'
import type { Product } from '../../shared/types'
import { isUnitCompatible } from '../../shared/units'
import type { AppBindings } from '../auth'
import { offers, products } from '../db/schema'
import { fail, getDb, NOT_FOUND, OK, parseInput, readJson, requireOwned } from './http'

const productPatch = productInput.partial().refine((p) => p.name !== undefined || p.kind !== undefined, {
  message: 'Indique o que alterar.',
})

export function productsRoutes() {
  const routes = new Hono<AppBindings>()

  routes.post('/', async (c) => {
    const input = parseInput(productInput, await readJson(c))
    const product: Product = { id: crypto.randomUUID(), name: input.name, kind: input.kind }
    await getDb(c).insert(products).values({ ...product, userId: c.get('user').id })
    return c.json(product, 201)
  })

  routes.patch('/:id', async (c) => {
    const patch = parseInput(productPatch, await readJson(c))
    const db = getDb(c)
    const userId = c.get('user').id
    const current = await requireOwned(db, products, userId, c.req.param('id'), NOT_FOUND)

    if (patch.kind !== undefined && patch.kind !== current.kind) {
      const packs = await db
        .select({ packUnit: offers.packUnit })
        .from(offers)
        .where(and(eq(offers.productId, current.id), eq(offers.userId, userId)))
      const kind = patch.kind
      if (packs.some((o) => o.packUnit !== null && !isUnitCompatible(kind, o.packUnit))) {
        fail(400, 'Há ofertas com unidades incompatíveis com o novo tipo.')
      }
    }

    const [row] = await db
      .update(products)
      .set({ name: patch.name ?? current.name, kind: patch.kind ?? current.kind })
      .where(and(eq(products.id, current.id), eq(products.userId, userId)))
      .returning({ id: products.id, name: products.name, kind: products.kind })
    return c.json(row satisfies Product | undefined)
  })

  routes.delete('/:id', async (c) => {
    const [row] = await getDb(c)
      .delete(products)
      .where(and(eq(products.id, c.req.param('id')), eq(products.userId, c.get('user').id)))
      .returning({ id: products.id })
    if (!row) fail(NOT_FOUND.status, NOT_FOUND.message)
    return c.json(OK)
  })

  return routes
}
