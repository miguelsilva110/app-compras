import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { aiSettings } from '../../src/worker/db/schema'
import { createApp } from '../../src/worker/index'
import { applyMigrations, createSession, db, resetDatabase, USER_A, USER_B } from './helpers'

const IMAGE = { mime: 'image/jpeg', data: 'AAAA' }
const SECRET_KEY = 'sk-test-secret-1234'

const reply = (text: string) => Response.json({
  candidates: [{ content: { parts: [{ text }] } }],
  content: [{ type: 'text', text }],
  choices: [{ message: { content: text } }],
})

function setup(aiFetch: typeof fetch) {
  const app = createApp({ aiFetch })
  const call = (session: string, method: string, path: string, body?: unknown) =>
    app.request(
      `http://example.com${path}`,
      { method, headers: { cookie: `session=${session}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) },
      env,
    )
  return call
}

let session: string

beforeAll(applyMigrations)
beforeEach(async () => {
  await resetDatabase()
  session = await createSession(USER_A)
})

describe('IA: definições', () => {
  it('guarda a chave cifrada e nunca a devolve', async () => {
    const call = setup(vi.fn())
    const res = await call(session, 'PUT', '/api/ai', { provider: 'gemini', apiKey: SECRET_KEY })
    expect(res.status).toBe(200)

    const [row] = await db.select().from(aiSettings)
    expect(row?.keyCipher).not.toContain(SECRET_KEY)
    expect(row?.model).toBe('gemini-3.5-flash-lite')

    const get = await call(session, 'GET', '/api/ai')
    const text = await get.text()
    expect(text).not.toContain(SECRET_KEY)
    expect(JSON.parse(text)).toMatchObject({ provider: 'gemini', hasKey: true, available: true })
  })

  it('mudar o fornecedor sem chave nova mantém a chave', async () => {
    const call = setup(vi.fn())
    await call(session, 'PUT', '/api/ai', { provider: 'gemini', apiKey: SECRET_KEY })
    const res = await call(session, 'PUT', '/api/ai', { provider: 'openai', model: 'gpt-x' })
    expect(res.status).toBe(200)
    const [row] = await db.select().from(aiSettings)
    expect(row).toMatchObject({ provider: 'openai', model: 'gpt-x' })
  })

  it('sem chave guardada, mudar o fornecedor falha', async () => {
    const res = await setup(vi.fn())(session, 'PUT', '/api/ai', { provider: 'openai' })
    expect(res.status).toBe(400)
  })

  it('rejeita fornecedor desconhecido e remover apaga a chave', async () => {
    const call = setup(vi.fn())
    expect((await call(session, 'PUT', '/api/ai', { provider: 'x', apiKey: SECRET_KEY })).status).toBe(400)
    await call(session, 'PUT', '/api/ai', { provider: 'gemini', apiKey: SECRET_KEY })
    await call(session, 'DELETE', '/api/ai')
    expect(await db.select().from(aiSettings).where(eq(aiSettings.provider, 'gemini'))).toHaveLength(0)
  })

  it('cada utilizador só vê as suas definições', async () => {
    const call = setup(vi.fn())
    await call(session, 'PUT', '/api/ai', { provider: 'gemini', apiKey: SECRET_KEY })
    const other = await createSession(USER_B)
    const body = (await (await call(other, 'GET', '/api/ai')).json()) as { hasKey: boolean }
    expect(body.hasKey).toBe(false)
  })
})

describe('IA: extrair de uma foto', () => {
  it('sem IA ligada devolve 400', async () => {
    const res = await setup(vi.fn())(session, 'POST', '/api/ai/extract', IMAGE)
    expect(res.status).toBe(400)
  })

  it.each([
    ['gemini', 'generativelanguage.googleapis.com', 'x-goog-api-key'],
    ['anthropic', 'api.anthropic.com', 'x-api-key'],
    ['openai', 'api.openai.com', 'authorization'],
  ])('%s: chama o fornecedor certo com a chave e valida a resposta', async (provider, host, header) => {
    const aiFetch = vi.fn(async () =>
      reply('```json\n{"brand":"Mimosa","price":1.29,"packQty":1,"packUnit":"l","nutrition":{"fat":1.6,"protein":"mau"},"extra":1}\n```'),
    )
    const call = setup(aiFetch as unknown as typeof fetch)
    await call(session, 'PUT', '/api/ai', { provider, apiKey: SECRET_KEY })

    const res = await call(session, 'POST', '/api/ai/extract', IMAGE)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ brand: 'Mimosa', price: '1,29', packQty: 1, packUnit: 'l' })

    const [url, init] = aiFetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(new URL(url).host).toBe(host)
    expect(JSON.stringify(init.headers)).toContain(SECRET_KEY)
    expect(JSON.stringify(init.headers).toLowerCase()).toContain(header)
  })

  it('mapeia chave recusada, limite e erro do fornecedor sem expor a chave', async () => {
    for (const [status, expected] of [[401, 400], [429, 429], [500, 502]] as const) {
      const call = setup((async () => new Response(`erro ${SECRET_KEY}`, { status })) as typeof fetch)
      await call(session, 'PUT', '/api/ai', { provider: 'gemini', apiKey: SECRET_KEY })
      const res = await call(session, 'POST', '/api/ai/extract', IMAGE)
      expect(res.status).toBe(expected)
      expect(await res.text()).not.toContain(SECRET_KEY)
    }
  })

  it('resposta que não é JSON dá 502', async () => {
    const call = setup((async () => reply('não sei')) as typeof fetch)
    await call(session, 'PUT', '/api/ai', { provider: 'gemini', apiKey: SECRET_KEY })
    expect((await call(session, 'POST', '/api/ai/extract', IMAGE)).status).toBe(502)
  })

  it('rejeita formato e dados inválidos', async () => {
    const call = setup(vi.fn())
    await call(session, 'PUT', '/api/ai', { provider: 'gemini', apiKey: SECRET_KEY })
    expect((await call(session, 'POST', '/api/ai/extract', { mime: 'image/gif', data: 'AAAA' })).status).toBe(400)
    expect((await call(session, 'POST', '/api/ai/extract', { mime: 'image/png', data: 'a b!' })).status).toBe(400)
  })
})

describe('IA: sugerir emoji', () => {
  it('sem IA ligada e nome vazio dão 400', async () => {
    const call = setup(vi.fn())
    expect((await call(session, 'POST', '/api/ai/emoji', { name: 'Leite' })).status).toBe(400)
    await call(session, 'PUT', '/api/ai', { provider: 'gemini', apiKey: SECRET_KEY })
    expect((await call(session, 'POST', '/api/ai/emoji', { name: '  ' })).status).toBe(400)
  })

  it.each([
    ['gemini', 'generativelanguage.googleapis.com'],
    ['anthropic', 'api.anthropic.com'],
    ['openai', 'api.openai.com'],
  ])('%s: pede só texto, com o nome do produto, e devolve o emoji', async (provider, host) => {
    const aiFetch = vi.fn(async () => reply('🥛'))
    const call = setup(aiFetch as unknown as typeof fetch)
    await call(session, 'PUT', '/api/ai', { provider, apiKey: SECRET_KEY })

    const res = await call(session, 'POST', '/api/ai/emoji', { name: 'Leite de soja' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ emoji: '🥛' })

    const [url, init] = aiFetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(new URL(url).host).toBe(host)
    const body = String(init.body)
    expect(body).toContain('Leite de soja')
    expect(body).not.toMatch(/inline_data|image_url|"type":"image"/)
  })

  it('devolve null se a resposta não for um emoji e usa só o primeiro', async () => {
    const call = setup((async () => reply('não sei')) as typeof fetch)
    await call(session, 'PUT', '/api/ai', { provider: 'gemini', apiKey: SECRET_KEY })
    expect(await (await call(session, 'POST', '/api/ai/emoji', { name: 'Leite' })).json()).toEqual({ emoji: null })

    const two = setup((async () => reply('🥛 🧀')) as typeof fetch)
    expect(await (await two(session, 'POST', '/api/ai/emoji', { name: 'Leite' })).json()).toEqual({ emoji: '🥛' })
  })

  it('o erro do fornecedor não revela a chave', async () => {
    const call = setup((async () => new Response(`erro ${SECRET_KEY}`, { status: 500 })) as typeof fetch)
    await call(session, 'PUT', '/api/ai', { provider: 'gemini', apiKey: SECRET_KEY })
    const res = await call(session, 'POST', '/api/ai/emoji', { name: 'Leite' })
    expect(res.status).toBe(502)
    expect(await res.text()).not.toContain(SECRET_KEY)
  })
})
