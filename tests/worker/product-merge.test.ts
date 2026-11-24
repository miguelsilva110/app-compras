import { env } from 'cloudflare:workers'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Offer, PricePoint, Product, Snapshot, Store } from '../../src/shared/types'
import { applyMigrations, clientFor, createSession, resetDatabase, USER_A, USER_B } from './helpers'

type Client = ReturnType<typeof clientFor>

const json = async <T>(res: Response) => (await res.json()) as T
const store = async (c: Client, name: string) => json<Store>(await c.post('/api/stores', { name }))
const product = async (c: Client, name: string, kind = 'weight') => json<Product>(await c.post('/api/products', { name, kind }))
const offer = async (c: Client, productId: string, storeId: string, price: string, brand = 'M') =>
  (await json<{ offer: Offer }>(await c.post('/api/offers', { productId, storeId, brand, priceMode: 'pack', price, packQty: 1, packUnit: 'kg' }))).offer
const snapshot = async (c: Client) => json<Snapshot>(await c.get('/api/snapshot'))
const history = async (c: Client, id: string) => (await json<{ points: PricePoint[] }>(await c.get(`/api/offers/${id}/history`))).points
const sleep = () => new Promise((r) => setTimeout(r, 5))

beforeAll(applyMigrations)
beforeEach(resetDatabase)

describe('nome repetido', () => {
  it('criar ou renomear para um nome repetido dá 409, e renomear para o próprio nome não', async () => {
    const a = clientFor(await createSession(USER_A))
    const soy = await product(a, 'Leite soja', 'volume')
    const other = await product(a, 'Leite aveia', 'volume')

    expect((await a.post('/api/products', { name: 'LEITE  Soja', kind: 'volume' })).status).toBe(409)
    expect((await a.post('/api/products', { name: 'leite sója', kind: 'volume' })).status).toBe(409)
    expect((await a.patch(`/api/products/${other.id}`, { name: 'Leite Soja' })).status).toBe(409)
    expect((await a.patch(`/api/products/${soy.id}`, { name: 'Leite Soja' })).status).toBe(200)
  })

  it('o mesmo nome noutro grupo é permitido', async () => {
    const a = clientFor(await createSession(USER_A))
    const b = clientFor(await createSession(USER_B))
    await product(a, 'Arroz')
    expect((await b.post('/api/products', { name: 'Arroz', kind: 'weight' })).status).toBe(201)
  })
})

describe('juntar produtos', () => {
  it('passa as ofertas para o destino e apaga a origem', async () => {
    const a = clientFor(await createSession(USER_A))
    const lidl = await store(a, 'Lidl')
    const from = await product(a, 'Leite de soja')
    const into = await product(a, 'Bebida de soja')
    const o = await offer(a, from.id, lidl.id, '1,00')

    const res = await a.post(`/api/products/${from.id}/merge`, { intoId: into.id })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, movedOffers: 1, mergedOffers: 0 })

    const snap = await snapshot(a)
    expect(snap.products.map((p) => p.id)).toEqual([into.id])
    expect(snap.offers).toEqual([expect.objectContaining({ id: o.id, productId: into.id })])
  })

  it('ofertas iguais fundem-se: fica a mais recente e o histórico da que sai passa para a que fica', async () => {
    const a = clientFor(await createSession(USER_A))
    const lidl = await store(a, 'Lidl')
    const from = await product(a, 'A')
    const into = await product(a, 'B')
    const oldOffer = await offer(a, into.id, lidl.id, '1,00')
    await sleep()
    const newOffer = await offer(a, from.id, lidl.id, '1,20')

    const res = await a.post(`/api/products/${from.id}/merge`, { intoId: into.id })
    expect(await res.json()).toMatchObject({ movedOffers: 1, mergedOffers: 1 })

    const snap = await snapshot(a)
    expect(snap.offers).toHaveLength(1)
    expect(snap.offers[0]).toMatchObject({ id: newOffer.id, productId: into.id, priceCents: 120 })
    expect((await history(a, newOffer.id)).map((p) => p.priceCents).sort()).toEqual([100, 120])
    expect(oldOffer.id).not.toBe(newOffer.id)
  })

  it('quando a oferta do destino é a mais recente, fica essa', async () => {
    const a = clientFor(await createSession(USER_A))
    const lidl = await store(a, 'Lidl')
    const from = await product(a, 'A')
    const into = await product(a, 'B')
    const oldOffer = await offer(a, from.id, lidl.id, '1,00')
    await sleep()
    const newOffer = await offer(a, into.id, lidl.id, '1,20')

    await a.post(`/api/products/${from.id}/merge`, { intoId: into.id })
    const snap = await snapshot(a)
    expect(snap.offers.map((o) => o.id)).toEqual([newOffer.id])
    expect((await history(a, newOffer.id)).map((p) => p.priceCents).sort()).toEqual([100, 120])
    expect(oldOffer.id).not.toBe(newOffer.id)
  })

  it('a escolha do destino mantém-se; sem escolha no destino, passa a da origem', async () => {
    const a = clientFor(await createSession(USER_A))
    const lidl = await store(a, 'Lidl')
    const conti = await store(a, 'Continente')
    const from = await product(a, 'A')
    const into = await product(a, 'B')
    const fromOffer = await offer(a, from.id, lidl.id, '1,00')
    const intoOffer = await offer(a, into.id, conti.id, '2,00')
    await a.put(`/api/choices/${from.id}`, { kind: 'offer', offerId: fromOffer.id })
    await a.put(`/api/choices/${into.id}`, { kind: 'offer', offerId: intoOffer.id })
    await a.post(`/api/products/${from.id}/merge`, { intoId: into.id })
    expect((await snapshot(a)).choices).toEqual([{ productId: into.id, kind: 'offer', offerId: intoOffer.id }])

    const from2 = await product(a, 'C')
    const into2 = await product(a, 'D')
    const o2 = await offer(a, from2.id, lidl.id, '1,00')
    await a.put(`/api/choices/${from2.id}`, { kind: 'offer', offerId: o2.id })
    await a.post(`/api/products/${from2.id}/merge`, { intoId: into2.id })
    expect((await snapshot(a)).choices).toContainEqual({ productId: into2.id, kind: 'offer', offerId: o2.id })
  })

  it('uma escolha que apontava para a oferta eliminada passa para a que ficou', async () => {
    const a = clientFor(await createSession(USER_A))
    const lidl = await store(a, 'Lidl')
    const from = await product(a, 'A')
    const into = await product(a, 'B')
    const intoOffer = await offer(a, into.id, lidl.id, '1,00')
    await a.put(`/api/choices/${into.id}`, { kind: 'offer', offerId: intoOffer.id })
    await sleep()
    const fromOffer = await offer(a, from.id, lidl.id, '1,20')

    await a.post(`/api/products/${from.id}/merge`, { intoId: into.id })
    expect((await snapshot(a)).choices).toEqual([{ productId: into.id, kind: 'offer', offerId: fromOffer.id }])
  })

  it('itens de lista dos dois produtos somam as quantidades, e só ficam comprados se ambos estavam', async () => {
    const a = clientFor(await createSession(USER_A))
    const from = await product(a, 'A')
    const into = await product(a, 'B')
    await a.post('/api/list', { productId: from.id, qty: 2, bought: true })
    await a.post('/api/list', { productId: into.id, qty: 1.5, bought: false })

    const res = await a.post(`/api/products/${from.id}/merge`, { intoId: into.id })
    expect(await res.json()).toMatchObject({ movedItems: 1 })
    expect((await snapshot(a)).listItems).toEqual([expect.objectContaining({ productId: into.id, qty: 3.5, bought: false })])

    const x = await product(a, 'X')
    const y = await product(a, 'Y')
    await a.post('/api/list', { productId: x.id, qty: 1, bought: true })
    await a.post(`/api/products/${x.id}/merge`, { intoId: y.id })
    expect((await snapshot(a)).listItems.find((i) => i.productId === y.id)).toMatchObject({ qty: 1, bought: true })
  })

  it('as compras do histórico passam para o destino', async () => {
    const a = clientFor(await createSession(USER_A))
    const from = await product(a, 'A')
    const into = await product(a, 'B')
    await a.post('/api/list', { productId: from.id, qty: 1, bought: true })
    await a.post('/api/list/checkout', {})

    await a.post(`/api/products/${from.id}/merge`, { intoId: into.id })
    const row = await env.DB.prepare('SELECT product_id FROM purchases').first<{ product_id: string }>()
    expect(row?.product_id).toBe(into.id)
  })

  it('recusa tipos diferentes, o mesmo produto e produtos de outro grupo, sem alterar nada', async () => {
    const a = clientFor(await createSession(USER_A))
    const b = clientFor(await createSession(USER_B))
    const kg = await product(a, 'Arroz')
    const litre = await product(a, 'Leite', 'volume')
    const foreign = await product(b, 'Massa')

    expect((await a.post(`/api/products/${kg.id}/merge`, { intoId: litre.id })).status).toBe(400)
    expect((await a.post(`/api/products/${kg.id}/merge`, { intoId: kg.id })).status).toBe(400)
    expect((await a.post(`/api/products/${kg.id}/merge`, { intoId: foreign.id })).status).toBe(400)
    expect((await a.post(`/api/products/${foreign.id}/merge`, { intoId: kg.id })).status).toBe(404)
    expect((await snapshot(a)).products).toHaveLength(2)
    expect((await snapshot(b)).products).toHaveLength(1)
  })
})
