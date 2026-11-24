import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import type { AppBindings } from '../auth'
import { decryptKey, encryptKey } from '../ai/crypto'
import { AiError, DEFAULT_MODELS, PROVIDERS, extractFromImage, suggestEmoji } from '../ai/providers'
import { aiSettings } from '../db/schema'
import { fail, getDb, OK, parseInput, readJson } from './http'

const MAX_IMAGE_CHARS = 6_000_000

const settingsInput = z.object({
  provider: z.enum(PROVIDERS, { error: 'Fornecedor inválido.' }),
  model: z.string().trim().max(80, 'Modelo demasiado longo.').regex(/^[\w.:\-/]*$/, 'Modelo inválido.').optional(),
  apiKey: z.string().trim().min(8, 'Chave inválida.').max(500, 'Chave inválida.').optional(),
})

const emojiRequest = z.object({ name: z.string({ error: 'Indique o nome.' }).trim().min(1, 'Indique o nome.').max(80, 'Nome demasiado longo.') })

const extractInput = z.object({
  mime: z.enum(['image/jpeg', 'image/png', 'image/webp'], { error: 'Formato de imagem não suportado.' }),
  data: z.string({ error: 'Imagem em falta.' }).min(1, 'Imagem em falta.').max(MAX_IMAGE_CHARS, 'Imagem demasiado grande.').regex(/^[A-Za-z0-9+/=]+$/, 'Imagem inválida.'),
})

function jsonError(status: 400 | 401 | 413 | 429 | 502 | 503, message: string): never {
  throw new HTTPException(status, { res: Response.json({ error: message }, { status }) })
}

export function aiRoutes(deps: { fetch?: typeof fetch } = {}) {
  const routes = new Hono<AppBindings>()

  routes.get('/', async (c) => {
    const [row] = await getDb(c).select().from(aiSettings).where(eq(aiSettings.userId, c.get('user').id)).limit(1)
    return c.json({
      available: Boolean(c.env.AI_KEY_SECRET),
      provider: row?.provider ?? null,
      model: row?.model ?? null,
      hasKey: Boolean(row),
      defaults: DEFAULT_MODELS,
    })
  })

  routes.put('/', async (c) => {
    const input = parseInput(settingsInput, await readJson(c))
    const userId = c.get('user').id
    const db = getDb(c)
    const [existing] = await db.select().from(aiSettings).where(eq(aiSettings.userId, userId)).limit(1)
    const model = input.model || DEFAULT_MODELS[input.provider]
    if (input.apiKey === undefined) {
      if (!existing) fail(400, 'Indique a chave.')
      await db.update(aiSettings).set({ provider: input.provider, model }).where(eq(aiSettings.userId, userId))
      return c.json(OK)
    }
    const enc = await encryptKey(c.env.AI_KEY_SECRET, userId, input.apiKey)
    if (!enc) jsonError(503, 'A IA não está configurada no servidor (falta AI_KEY_SECRET).')
    await db
      .insert(aiSettings)
      .values({ userId, provider: input.provider, model, keyCipher: enc.cipher, keyIv: enc.iv })
      .onConflictDoUpdate({ target: aiSettings.userId, set: { provider: input.provider, model, keyCipher: enc.cipher, keyIv: enc.iv } })
    return c.json(OK)
  })

  routes.delete('/', async (c) => {
    await getDb(c).delete(aiSettings).where(eq(aiSettings.userId, c.get('user').id))
    return c.json(OK)
  })

  routes.post('/extract', async (c) => {
    const input = parseInput(extractInput, await readJson(c))
    const userId = c.get('user').id
    const [row] = await getDb(c).select().from(aiSettings).where(eq(aiSettings.userId, userId)).limit(1)
    if (!row) fail(400, 'Ligue primeiro uma IA nas Definições.')
    const apiKey = await decryptKey(c.env.AI_KEY_SECRET, userId, { cipher: row.keyCipher, iv: row.keyIv })
    if (!apiKey) jsonError(503, 'Não foi possível ler a chave guardada. Volte a introduzi-la nas Definições.')
    try {
      const result = await extractFromImage({
        provider: row.provider,
        model: row.model,
        apiKey,
        image: input,
        fetch: deps.fetch ?? fetch,
      })
      return c.json(result)
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      if (error.kind === 'auth') jsonError(400, error.message)
      if (error.kind === 'rate') jsonError(429, error.message)
      jsonError(502, error.message)
    }
  })

  routes.post('/emoji', async (c) => {
    const input = parseInput(emojiRequest, await readJson(c))
    const userId = c.get('user').id
    const [row] = await getDb(c).select().from(aiSettings).where(eq(aiSettings.userId, userId)).limit(1)
    if (!row) fail(400, 'Ligue primeiro uma IA nas Definições.')
    const apiKey = await decryptKey(c.env.AI_KEY_SECRET, userId, { cipher: row.keyCipher, iv: row.keyIv })
    if (!apiKey) jsonError(503, 'Não foi possível ler a chave guardada. Volte a introduzi-la nas Definições.')
    try {
      const emoji = await suggestEmoji({ provider: row.provider, model: row.model, apiKey, name: input.name, fetch: deps.fetch ?? fetch })
      return c.json({ emoji })
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      if (error.kind === 'auth') jsonError(400, error.message)
      if (error.kind === 'rate') jsonError(429, error.message)
      jsonError(502, error.message)
    }
  })

  return routes
}
