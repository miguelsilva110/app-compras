import { Hono } from 'hono'
import { choiceInput } from '../../shared/schemas'
import type { Choice } from '../../shared/types'
import type { AppBindings } from '../auth'
import { choices, offers, products } from '../db/schema'
import { fail, getDb, NOT_FOUND, parseInput, readJson, requireOwned } from './http'

export function choicesRoutes() {
  const routes = new Hono<AppBindings>()

  routes.put('/:productId', async (c) => {
    const input = parseInput(choiceInput, { ...(await readJson(c)), productId: c.req.param('productId') })
    const db = getDb(c)
    const userId = c.get('user').id
    const groupId = c.get('groupId')
    await requireOwned(db, products, groupId, input.productId, NOT_FOUND)

    let offerId: string | null = null
    if (input.kind === 'offer') {
      const offer = await requireOwned(db, offers, groupId, input.offerId ?? '', {
        status: 400,
        message: 'Oferta inválida.',
      })
      if (offer.productId !== input.productId) fail(400, 'A oferta não pertence a este produto.')
      offerId = offer.id
    }

    const choice: Choice = { productId: input.productId, kind: input.kind, offerId }
    await db
      .insert(choices)
      .values({ userId, groupId, ...choice })
      .onConflictDoUpdate({ target: [choices.groupId, choices.productId], set: { kind: choice.kind, offerId } })
    return c.json(choice)
  })

  return routes
}
