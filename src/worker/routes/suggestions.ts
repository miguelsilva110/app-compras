import { and, eq, gte } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { suggestList, type ReviewedItem } from '../../shared/suggestions'
import type { AppBindings } from '../auth'
import { decryptKey } from '../ai/crypto'
import { AiError, reviewItem, reviewSuggestions } from '../ai/providers'
import { aiSettings, listItems, products, purchases } from '../db/schema'
import { fail, getDb, parseInput, readJson } from './http'
import type { Db } from './http'

const HISTORY_DAYS = 180
const MAX_DAYS = 60
const MAX_CATALOG = 300

const daysInput = z.coerce
  .number({ error: 'Indique o número de dias.' })
  .int('Indique o número de dias.')
  .min(1, 'Indique entre 1 e 60 dias.')
  .max(MAX_DAYS, 'Indique entre 1 e 60 dias.')

async function load(db: Db, groupId: string, days: number, now = new Date()) {
  const since = new Date(now.getTime() - HISTORY_DAYS * 86_400_000).toISOString()
  const [rows, productRows, itemRows] = await Promise.all([
    db
      .select({ productId: purchases.productId, tripId: purchases.tripId, qty: purchases.qty, boughtAt: purchases.boughtAt })
      .from(purchases)
      .where(and(eq(purchases.groupId, groupId), gte(purchases.boughtAt, since))),
    db.select({ id: products.id, name: products.name }).from(products).where(eq(products.groupId, groupId)),
    db.select({ productId: listItems.productId }).from(listItems).where(eq(listItems.groupId, groupId)),
  ])
  const names = new Map(productRows.map((p) => [p.id, p.name]))
  const onList = new Set(itemRows.map((i) => i.productId))
  const history = rows.flatMap((r) => (r.productId ? [{ productId: r.productId, tripId: r.tripId, qty: r.qty, boughtAt: r.boughtAt }] : []))
  return { suggestions: suggestList(history, names, onList, days, now), names, onList }
}

export function suggestionsRoutes(deps: { fetch?: typeof fetch } = {}) {
  const routes = new Hono<AppBindings>()

  routes.get('/', async (c) => {
    const days = parseInput(z.object({ days: daysInput }), c.req.query()).days
    const { suggestions } = await load(getDb(c), c.get('groupId'), days)
    return c.json({ days, suggestions })
  })

  routes.post('/review', async (c) => {
    const { days } = parseInput(z.object({ days: daysInput }), await readJson(c))
    const db = getDb(c)
    const groupId = c.get('groupId')
    const userId = c.get('user').id
    const [settings] = await db.select().from(aiSettings).where(eq(aiSettings.userId, userId)).limit(1)
    if (!settings) fail(400, 'Ligue primeiro uma IA nas Definições.')
    const apiKey = await decryptKey(c.env.AI_KEY_SECRET, userId, { cipher: settings.keyCipher, iv: settings.keyIv })
    if (!apiKey) fail(400, 'Não foi possível ler a chave guardada. Volte a introduzi-la nas Definições.')

    const { suggestions, names, onList } = await load(db, groupId, days)
    const catalog = [...names]
      .filter(([id]) => !onList.has(id))
      .sort((a, b) => a[1].localeCompare(b[1], 'pt'))
      .slice(0, MAX_CATALOG)
      .map(([productId, productName]) => ({ productId, productName }))

    let raw: unknown[]
    try {
      raw = await reviewSuggestions({
        provider: settings.provider,
        model: settings.model,
        apiKey,
        fetch: deps.fetch ?? fetch,
        input: {
          days,
          suggestions: suggestions.map((s) => ({
            productId: s.productId,
            productName: s.productName,
            qty: s.qty,
            intervalDays: Math.round(s.intervalDays),
            lastDaysAgo: Math.round(s.lastDaysAgo),
          })),
          catalog,
        },
      })
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      return c.json({ error: error.message }, error.kind === 'auth' ? 400 : error.kind === 'rate' ? 429 : 502)
    }

    const valid = new Set(catalog.map((p) => p.productId))
    const seen = new Set<string>()
    const items: ReviewedItem[] = []
    for (const entry of raw) {
      const parsed = reviewItem.safeParse(entry)
      if (!parsed.success) continue
      const { productId, qty, reason } = parsed.data
      if (!valid.has(productId) || seen.has(productId)) continue
      seen.add(productId)
      items.push({ productId, productName: names.get(productId) ?? '', qty: Math.max(1, Math.round(qty)), reason: reason ?? null })
    }
    if (items.length === 0) return c.json({ error: 'A IA não devolveu produtos válidos. Tente outra vez.' }, 502)
    return c.json({ days, items, removed: suggestions.filter((s) => !seen.has(s.productId)).map((s) => s.productId) })
  })

  return routes
}
