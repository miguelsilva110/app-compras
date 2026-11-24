import { and, eq, ne } from 'drizzle-orm'
import { Hono } from 'hono'
import type { z } from 'zod'
import { offerInput } from '../../shared/schemas'
import type { Offer } from '../../shared/types'
import { isUnitCompatible, normalizeBrand, pricePerBase, toBaseQty } from '../../shared/units'
import type { AppBindings } from '../auth'
import { offers, products, stores } from '../db/schema'
import { fail, getDb, NOT_FOUND, OK, parseInput, readJson, requireOwned } from './http'
import type { Db } from './http'

type OfferRow = typeof offers.$inferSelect

export function toOffer(row: OfferRow): Offer {
  return {
    id: row.id,
    productId: row.productId,
    storeId: row.storeId,
    brand: row.brand,
    packQty: row.packQty,
    packUnit: row.packUnit,
    priceMode: row.priceMode,
    priceCents: row.priceCents,
    pricePerBaseCents: row.pricePerBaseCents,
    nutrition: row.nutrition,
    quality: row.quality,
    notes: row.notes,
    updatedAt: row.updatedAt,
  }
}

async function buildFields(db: Db, groupId: string, input: z.output<typeof offerInput>) {
  const product = await requireOwned(db, products, groupId, input.productId, { status: 400, message: 'Produto inválido.' })
  await requireOwned(db, stores, groupId, input.storeId, { status: 400, message: 'Loja inválida.' })

  let packQty: number | null = null
  let packUnit: OfferRow['packUnit'] = null
  let packQtyBase = 0
  let pricePerBaseCents = input.priceCents

  if (input.priceMode === 'pack') {
    if (input.packQty === undefined || input.packUnit === undefined) fail(400, 'Indique a embalagem.')
    if (!isUnitCompatible(product.kind, input.packUnit)) {
      fail(400, 'A unidade da embalagem não é compatível com o tipo do produto.')
    }
    packQty = input.packQty
    packUnit = input.packUnit
    packQtyBase = toBaseQty(packQty, packUnit)
    pricePerBaseCents = pricePerBase(input.priceCents, packQty, packUnit)
  }
  if (!Number.isFinite(pricePerBaseCents)) fail(400, 'O preço por unidade é inválido.')

  return {
    productId: input.productId,
    storeId: input.storeId,
    brand: input.brand,
    brandNorm: normalizeBrand(input.brand),
    packQty,
    packUnit,
    packQtyBase,
    priceMode: input.priceMode,
    priceCents: input.priceCents,
    pricePerBaseCents,
    nutrition: input.nutrition ?? null,
    quality: input.quality ?? null,
    notes: input.notes ?? '',
    updatedAt: new Date().toISOString(),
  }
}

export function offersRoutes() {
  const routes = new Hono<AppBindings>()

  routes.post('/', async (c) => {
    const input = parseInput(offerInput, await readJson(c))
    const db = getDb(c)
    const userId = c.get('user').id
    const groupId = c.get('groupId')
    const fields = await buildFields(db, groupId, input)
    const id = crypto.randomUUID()

    const [row] = await db
      .insert(offers)
      .values({ id, userId, groupId, ...fields })
      .onConflictDoUpdate({
        target: [offers.groupId, offers.productId, offers.storeId, offers.brandNorm, offers.packQtyBase],
        set: {
          priceMode: fields.priceMode,
          priceCents: fields.priceCents,
          pricePerBaseCents: fields.pricePerBaseCents,
          ...(input.nutrition !== undefined && { nutrition: fields.nutrition }),
          ...(input.quality !== undefined && { quality: fields.quality }),
          ...(input.notes !== undefined && { notes: fields.notes }),
          updatedAt: fields.updatedAt,
        },
      })
      .returning()
    if (!row) throw new Error('A oferta não foi gravada')
    const wasCreated = row.id === id
    return c.json({ offer: toOffer(row), created: wasCreated }, wasCreated ? 201 : 200)
  })

  routes.patch('/:id', async (c) => {
    const input = parseInput(offerInput, await readJson(c))
    const db = getDb(c)
    const groupId = c.get('groupId')
    const current = await requireOwned(db, offers, groupId, c.req.param('id'), NOT_FOUND)
    if (input.productId !== current.productId) fail(400, 'Não é possível mudar o produto de uma oferta.')

    const fields = await buildFields(db, groupId, input)
    const [duplicate] = await db
      .select({ id: offers.id })
      .from(offers)
      .where(
        and(
          eq(offers.groupId, groupId),
          eq(offers.productId, fields.productId),
          eq(offers.storeId, fields.storeId),
          eq(offers.brandNorm, fields.brandNorm),
          eq(offers.packQtyBase, fields.packQtyBase),
          ne(offers.id, current.id),
        ),
      )
      .limit(1)
    if (duplicate) fail(409, 'Já existe uma oferta igual nesta loja.')

    const [row] = await db
      .update(offers)
      .set(fields)
      .where(and(eq(offers.id, current.id), eq(offers.groupId, groupId)))
      .returning()
    if (!row) throw new Error('A oferta não foi gravada')
    return c.json(toOffer(row))
  })

  routes.delete('/:id', async (c) => {
    const [row] = await getDb(c)
      .delete(offers)
      .where(and(eq(offers.id, c.req.param('id')), eq(offers.groupId, c.get('groupId'))))
      .returning({ id: offers.id })
    if (!row) fail(NOT_FOUND.status, NOT_FOUND.message)
    return c.json(OK)
  })

  return routes
}
