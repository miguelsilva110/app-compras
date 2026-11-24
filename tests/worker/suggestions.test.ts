import { env } from 'cloudflare:workers'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Product } from '../../src/shared/types'
import { createApp } from '../../src/worker/index'
import { applyMigrations, clientFor, createSession, resetDatabase, USER_A, USER_B } from './helpers'

type Client = ReturnType<typeof clientFor>

const SECRET_KEY = 'sk-test-secret-1234'
const json = async <T>(res: Response) => (await res.json()) as T
const product = async (c: Client, name: string) => json<Product>(await c.post('/api/products', { name, kind: 'weight' }))

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
let n = 0
async function buy(groupName: string, productId: string, productName: string, daysAgo: number, qty = 1) {
  n += 1
  await env.DB.prepare(
    `INSERT INTO purchases (id, group_id, trip_id, product_id, product_name, qty, bought_at)
     VALUES (?, (SELECT group_id FROM group_members gm JOIN users u ON u.id = gm.user_id WHERE u.email = ? LIMIT 1), ?, ?, ?, ?, ?)`,
  )
    .bind(`pur-${n}`, groupName, `trip-${productId}-${daysAgo}`, productId, productName, qty, ago(daysAgo))
    .run()
}

beforeAll(applyMigrations)
beforeEach(async () => {
  await resetDatabase()
  n = 0
})

describe('GET /api/suggestions', () => {
  it('sugere produtos com compras regulares, com o motivo calculado', async () => {
    const a = clientFor(await createSession(USER_A))
    const milk = await product(a, 'Leite')
    for (const d of [14, 9, 4]) await buy(USER_A.email, milk.id, 'Leite', d, 2)

    const res = await json<{ days: number; suggestions: { productId: string; qty: number; intervalDays: number }[] }>(await a.get('/api/suggestions?days=7'))
    expect(res.days).toBe(7)
    expect(res.suggestions).toEqual([expect.objectContaining({ productId: milk.id, qty: 3 })])
    expect(res.suggestions[0]?.intervalDays).toBeCloseTo(5, 3)
  })

  it('não sugere o que já está na lista nem produtos com uma só compra', async () => {
    const a = clientFor(await createSession(USER_A))
    const milk = await product(a, 'Leite')
    const salt = await product(a, 'Sal')
    for (const d of [14, 9, 4]) await buy(USER_A.email, milk.id, 'Leite', d)
    await buy(USER_A.email, salt.id, 'Sal', 3)
    await a.post('/api/list', { productId: milk.id, qty: 1 })

    expect((await json<{ suggestions: unknown[] }>(await a.get('/api/suggestions?days=7'))).suggestions).toEqual([])
  })

  it('valida os dias e não mistura grupos', async () => {
    const a = clientFor(await createSession(USER_A))
    const b = clientFor(await createSession(USER_B))
    const milk = await product(a, 'Leite')
    for (const d of [14, 9, 4]) await buy(USER_A.email, milk.id, 'Leite', d)

    for (const days of ['0', '61', 'abc', '']) expect((await a.get(`/api/suggestions?days=${days}`)).status).toBe(400)
    expect((await a.get('/api/suggestions')).status).toBe(400)
    expect((await json<{ suggestions: unknown[] }>(await b.get('/api/suggestions?days=7'))).suggestions).toEqual([])
  })
})

describe('POST /api/suggestions/review (IA)', () => {
  const reply = (text: string) => Response.json({ candidates: [{ content: { parts: [{ text }] } }] })

  async function setup(aiText: string | (() => Response)) {
    const aiFetch = vi.fn(async () => (typeof aiText === 'string' ? reply(aiText) : aiText()))
    const app = createApp({ aiFetch: aiFetch as unknown as typeof fetch })
    const session = await createSession(USER_A)
    const call = (method: string, path: string, body?: unknown) =>
      app.request(`http://example.com${path}`, { method, headers: { cookie: `session=${session}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }, env)
    const a = clientFor(session)
    const milk = await product(a, 'Leite')
    const rice = await product(a, 'Arroz')
    const bread = await product(a, 'Pão')
    for (const d of [14, 9, 4]) await buy(USER_A.email, milk.id, 'Leite', d, 2)
    await call('PUT', '/api/ai', { provider: 'gemini', apiKey: SECRET_KEY })
    return { call, aiFetch, milk, rice, bread }
  }

  it('sem IA ligada dá 400', async () => {
    const a = clientFor(await createSession(USER_A))
    expect((await a.post('/api/suggestions/review', { days: 7 })).status).toBe(400)
  })

  it('aceita ajustes e acrescentos de produtos que existem, e envia só nomes e números', async () => {
    const { call, aiFetch, milk, rice } = await setup('')
    aiFetch.mockImplementation(async () => reply(JSON.stringify({ items: [{ productId: milk.id, qty: 4, reason: 'família grande' }, { productId: rice.id, qty: 1.4 }] })))

    const res = await call('POST', '/api/suggestions/review', { days: 7 })
    expect(res.status).toBe(200)
    const body = await json<{ items: { productId: string; productName: string; qty: number; reason: string | null }[]; removed: string[] }>(res)
    expect(body.items).toEqual([
      { productId: milk.id, productName: 'Leite', qty: 4, reason: 'família grande' },
      { productId: rice.id, productName: 'Arroz', qty: 1, reason: null },
    ])
    expect(body.removed).toEqual([])

    const sent = String((aiFetch.mock.calls[0] as unknown as [string, RequestInit])[1].body)
    expect(sent).toContain('Leite')
    expect(sent).not.toMatch(/priceCents|price_cents|inline_data/)
  })

  it('descarta produtos inventados, repetidos e quantidades inválidas, e indica o que a IA retirou', async () => {
    const { call, aiFetch, milk, rice, bread } = await setup('')
    aiFetch.mockImplementation(async () =>
      reply(
        JSON.stringify({
          items: [
            { productId: 'inventado', qty: 2 },
            { productId: rice.id, qty: -3 },
            { productId: rice.id, qty: 2 },
            { productId: rice.id, qty: 5 },
            { productId: bread.id, qty: 'muitos' },
            'lixo',
          ],
        }),
      ),
    )

    const body = await json<{ items: { productId: string; qty: number }[]; removed: string[] }>(await call('POST', '/api/suggestions/review', { days: 7 }))
    expect(body.items).toEqual([expect.objectContaining({ productId: rice.id, qty: 2 })])
    expect(body.removed).toEqual([milk.id])
  })

  it('sem nenhum produto válido dá 502 em vez de apagar as sugestões', async () => {
    const { call, aiFetch } = await setup('')
    aiFetch.mockImplementation(async () => reply(JSON.stringify({ items: [{ productId: 'inventado', qty: 2 }] })))
    expect((await call('POST', '/api/suggestions/review', { days: 7 })).status).toBe(502)
  })

  it('resposta que não é JSON dá 502, e o erro do fornecedor não revela a chave', async () => {
    const { call, aiFetch } = await setup('')
    aiFetch.mockImplementation(async () => reply('não sei'))
    expect((await call('POST', '/api/suggestions/review', { days: 7 })).status).toBe(502)

    aiFetch.mockImplementation(async () => new Response(`erro ${SECRET_KEY}`, { status: 500 }))
    const res = await call('POST', '/api/suggestions/review', { days: 7 })
    expect(res.status).toBe(502)
    expect(await res.text()).not.toContain(SECRET_KEY)
  })

  it('valida os dias', async () => {
    const { call } = await setup('')
    expect((await call('POST', '/api/suggestions/review', { days: 0 })).status).toBe(400)
    expect((await call('POST', '/api/suggestions/review', {})).status).toBe(400)
  })
})
