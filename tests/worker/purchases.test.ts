import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { ListItem, Offer, Product, PurchaseTrip, Snapshot, Store } from '../../src/shared/types'
import { applyMigrations, clientFor, createSession, resetDatabase, USER_A, USER_B } from './helpers'

type Client = ReturnType<typeof clientFor>

const json = async <T>(res: Response) => (await res.json()) as T
const store = async (c: Client, name: string) => json<Store>(await c.post('/api/stores', { name }))
const product = async (c: Client, name: string, kind = 'weight') => json<Product>(await c.post('/api/products', { name, kind }))
const offer = async (c: Client, productId: string, storeId: string, price: string, mode: 'pack' | 'per_base' = 'pack') =>
  (
    await json<{ offer: Offer }>(
      await c.post('/api/offers', {
        productId,
        storeId,
        brand: 'M',
        priceMode: mode,
        price,
        ...(mode === 'pack' ? { packQty: 1, packUnit: 'kg' } : {}),
      }),
    )
  ).offer
const cheapest = (c: Client, productId: string) => c.put(`/api/choices/${productId}`, { kind: 'cheapest' })
const listed = async (c: Client, productId: string, qty = 1, bought = true) =>
  json<ListItem>(await c.post('/api/list', { productId, qty, bought }))
const snapshot = async (c: Client) => json<Snapshot>(await c.get('/api/snapshot'))
const trips = async (c: Client, qs = '') => json<{ trips: PurchaseTrip[]; nextBefore: string | null }>(await c.get(`/api/purchases${qs}`))

describe('compras', () => {
  beforeAll(applyMigrations)
  beforeEach(resetDatabase)

  it('concluir grava uma linha por item comprado e apaga-os da lista; os não comprados ficam', async () => {
    const a = clientFor(await createSession(USER_A))
    const lidl = await store(a, 'Lidl')
    const rice = await product(a, 'Arroz')
    const pasta = await product(a, 'Massa')
    await offer(a, rice.id, lidl.id, '1,50')
    await cheapest(a, rice.id)
    await listed(a, rice.id, 2)
    const todo = await listed(a, pasta.id, 1, false)

    const res = await a.post('/api/list/checkout', {})
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, recorded: 1 })

    expect((await snapshot(a)).listItems).toEqual([todo])
    const { trips: list } = await trips(a)
    expect(list).toHaveLength(1)
    expect(list[0]?.items).toEqual([
      expect.objectContaining({ productName: 'Arroz', storeName: 'Lidl', qty: 2, unitPriceCents: 150 }),
    ])
  })

  it('a loja e o preço vêm da oferta escolhida', async () => {
    const a = clientFor(await createSession(USER_A))
    const lidl = await store(a, 'Lidl')
    const conti = await store(a, 'Continente')
    const rice = await product(a, 'Arroz')
    await offer(a, rice.id, lidl.id, '1,00')
    const dear = await offer(a, rice.id, conti.id, '2,00')
    await a.put(`/api/choices/${rice.id}`, { kind: 'offer', offerId: dear.id })
    await listed(a, rice.id)

    await a.post('/api/list/checkout', {})
    const item = (await trips(a)).trips[0]?.items[0]
    expect(item).toMatchObject({ storeName: 'Continente', unitPriceCents: 200 })
  })

  it('com "Estou em" uma loja, itens sem escolha usam a oferta mais barata dessa loja', async () => {
    const a = clientFor(await createSession(USER_A))
    const lidl = await store(a, 'Lidl')
    const conti = await store(a, 'Continente')
    const rice = await product(a, 'Arroz')
    await offer(a, rice.id, lidl.id, '1,00')
    await offer(a, rice.id, conti.id, '0,80')
    await listed(a, rice.id)

    await a.post('/api/list/checkout', { storeId: lidl.id })
    expect((await trips(a)).trips[0]?.items[0]).toMatchObject({ storeName: 'Lidl', unitPriceCents: 100 })
  })

  it('item sem oferta grava sem loja nem preço', async () => {
    const a = clientFor(await createSession(USER_A))
    const rice = await product(a, 'Arroz')
    await listed(a, rice.id)

    await a.post('/api/list/checkout', {})
    const trip = (await trips(a)).trips[0]
    expect(trip?.items[0]).toMatchObject({ storeId: null, storeName: null, unitPriceCents: null })
    expect(trip).toMatchObject({ unpricedCount: 1, totalCents: 0, storeNames: [] })
  })

  it('sem itens comprados dá 400 e loja de outro grupo dá 400', async () => {
    const a = clientFor(await createSession(USER_A))
    const b = clientFor(await createSession(USER_B))
    const rice = await product(a, 'Arroz')
    await listed(a, rice.id, 1, false)
    expect((await a.post('/api/list/checkout', {})).status).toBe(400)

    await listed(a, rice.id)
    const foreign = await store(b, 'Lidl')
    expect((await a.post('/api/list/checkout', { storeId: foreign.id })).status).toBe(400)
    expect((await snapshot(a)).listItems).toHaveLength(2)
  })

  it('o histórico guarda os nomes depois de apagar a loja e o produto', async () => {
    const a = clientFor(await createSession(USER_A))
    const lidl = await store(a, 'Lidl')
    const rice = await product(a, 'Arroz')
    await offer(a, rice.id, lidl.id, '1,00')
    await cheapest(a, rice.id)
    await listed(a, rice.id)
    await a.post('/api/list/checkout', {})

    await a.del(`/api/products/${rice.id}`)
    await a.del(`/api/stores/${lidl.id}`)

    expect((await trips(a)).trips[0]?.items[0]).toMatchObject({
      productId: null,
      storeId: null,
      productName: 'Arroz',
      storeName: 'Lidl',
      unitPriceCents: 100,
    })
  })

  it('as idas aparecem da mais recente para a mais antiga e o total soma só itens com preço', async () => {
    const a = clientFor(await createSession(USER_A))
    const lidl = await store(a, 'Lidl')
    const rice = await product(a, 'Arroz')
    const pasta = await product(a, 'Massa')
    await offer(a, rice.id, lidl.id, '1,50')
    await cheapest(a, rice.id)
    await listed(a, rice.id, 3)
    await listed(a, pasta.id, 1)
    await a.post('/api/list/checkout', {})
    await new Promise((r) => setTimeout(r, 5))
    await listed(a, pasta.id, 1)
    await a.post('/api/list/checkout', {})

    const { trips: list } = await trips(a)
    expect(list).toHaveLength(2)
    expect(list[0]!.boughtAt > list[1]!.boughtAt).toBe(true)
    expect(list[1]).toMatchObject({ totalCents: 450, unpricedCount: 1, storeNames: ['Lidl'] })
  })

  it('a paginação devolve nextBefore e a página seguinte não repete idas', async () => {
    const a = clientFor(await createSession(USER_A))
    const rice = await product(a, 'Arroz')
    for (let i = 0; i < 3; i++) {
      await listed(a, rice.id)
      await a.post('/api/list/checkout', {})
      await new Promise((r) => setTimeout(r, 5))
    }

    const first = await trips(a, '?limit=2')
    expect(first.trips).toHaveLength(2)
    expect(first.nextBefore).toBe(first.trips[1]!.boughtAt)
    const second = await trips(a, `?limit=2&before=${encodeURIComponent(first.nextBefore!)}`)
    expect(second.trips).toHaveLength(1)
    expect(second.nextBefore).toBeNull()
    expect(new Set([...first.trips, ...second.trips].map((t) => t.id)).size).toBe(3)
  })

  it('concluir com mais de dez itens grava todos', async () => {
    const a = clientFor(await createSession(USER_A))
    for (let i = 0; i < 12; i++) await listed(a, (await product(a, `P${i}`)).id)

    const res = await a.post('/api/list/checkout', {})
    expect(await res.json()).toMatchObject({ recorded: 12 })
    expect((await trips(a)).trips[0]?.items).toHaveLength(12)
  })

  it('compras de outro grupo não aparecem', async () => {
    const a = clientFor(await createSession(USER_A))
    const b = clientFor(await createSession(USER_B))
    const rice = await product(a, 'Arroz')
    await listed(a, rice.id)
    await a.post('/api/list/checkout', {})

    expect((await trips(b)).trips).toEqual([])
  })
})
