import { env } from 'cloudflare:workers'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Offer, PricePoint, Product, Store } from '../../src/shared/types'
import { applyMigrations, clientFor, createSession, resetDatabase, USER_A, USER_B } from './helpers'

type Client = ReturnType<typeof clientFor>

async function setup(client: Client) {
  const store = (await (await client.post('/api/stores', { name: 'Continente' })).json()) as Store
  const product = (await (await client.post('/api/products', { name: 'Leite', kind: 'volume' })).json()) as Product
  return { store, product }
}

const packOffer = (productId: string, storeId: string, price: string, packQty = 1) => ({
  productId,
  storeId,
  brand: 'Mimosa',
  priceMode: 'pack',
  price,
  packQty,
  packUnit: 'l',
})

async function post(client: Client, body: unknown) {
  return (await (await client.post('/api/offers', body)).json()) as { offer: Offer; created: boolean }
}

async function history(client: Client, offerId: string) {
  const res = await client.get(`/api/offers/${offerId}/history`)
  return { status: res.status, points: ((await res.json()) as { points: PricePoint[] }).points }
}

describe('histórico de preços', () => {
  beforeAll(applyMigrations)
  beforeEach(resetDatabase)

  it('criar uma oferta grava o primeiro ponto', async () => {
    const a = clientFor(await createSession(USER_A))
    const { store, product } = await setup(a)
    const { offer } = await post(a, packOffer(product.id, store.id, '1,00'))

    expect(offer.previousPriceCents).toBeNull()
    expect(offer.priceChangedAt).toBeNull()
    const { points } = await history(a, offer.id)
    expect(points).toHaveLength(1)
    expect(points[0]).toMatchObject({ priceCents: 100, pricePerBaseCents: 100 })
  })

  it('registar o mesmo preço de novo não cria ponto', async () => {
    const a = clientFor(await createSession(USER_A))
    const { store, product } = await setup(a)
    const { offer } = await post(a, packOffer(product.id, store.id, '1,00'))
    const again = await post(a, packOffer(product.id, store.id, '1,00'))

    expect(again.offer.id).toBe(offer.id)
    expect((await history(a, offer.id)).points).toHaveLength(1)
    expect(again.offer.previousPriceCents).toBeNull()
  })

  it('registar outro preço pelo registo rápido grava ponto e atualiza previousPriceCents e priceChangedAt', async () => {
    const a = clientFor(await createSession(USER_A))
    const { store, product } = await setup(a)
    const { offer } = await post(a, packOffer(product.id, store.id, '1,00'))
    const changed = await post(a, packOffer(product.id, store.id, '1,10'))

    expect(changed.offer).toMatchObject({ id: offer.id, priceCents: 110, previousPriceCents: 100 })
    expect(changed.offer.priceChangedAt).toEqual(expect.any(String))
    const { points } = await history(a, offer.id)
    expect(points.map((p) => p.priceCents)).toEqual([100, 110])
  })

  it('editar a oferta (PATCH) com preço novo grava ponto', async () => {
    const a = clientFor(await createSession(USER_A))
    const { store, product } = await setup(a)
    const { offer } = await post(a, packOffer(product.id, store.id, '1,00'))
    const res = await a.patch(`/api/offers/${offer.id}`, packOffer(product.id, store.id, '0,90'))

    expect(((await res.json()) as Offer)).toMatchObject({ priceCents: 90, previousPriceCents: 100 })
    expect((await history(a, offer.id)).points.map((p) => p.priceCents)).toEqual([100, 90])
  })

  it('mudar o tamanho da embalagem muda o preço por unidade e grava ponto', async () => {
    const a = clientFor(await createSession(USER_A))
    const { store, product } = await setup(a)
    const { offer } = await post(a, packOffer(product.id, store.id, '2,00', 1))
    await a.patch(`/api/offers/${offer.id}`, packOffer(product.id, store.id, '2,00', 2))

    const { points } = await history(a, offer.id)
    expect(points.map((p) => p.pricePerBaseCents)).toEqual([200, 100])
  })

  it('editar só a nota ou a qualidade não grava ponto', async () => {
    const a = clientFor(await createSession(USER_A))
    const { store, product } = await setup(a)
    const { offer } = await post(a, packOffer(product.id, store.id, '1,00'))
    await a.patch(`/api/offers/${offer.id}`, { ...packOffer(product.id, store.id, '1,00'), notes: 'bom', quality: 4 })

    expect((await history(a, offer.id)).points).toHaveLength(1)
  })

  it('o histórico segue a oferta quando é apagada', async () => {
    const a = clientFor(await createSession(USER_A))
    const { store, product } = await setup(a)
    const { offer } = await post(a, packOffer(product.id, store.id, '1,00'))
    await a.del(`/api/offers/${offer.id}`)

    const rows = await env.DB.prepare('SELECT COUNT(*) AS n FROM price_history').first<{ n: number }>()
    expect(rows?.n).toBe(0)
  })

  it('o histórico de outro grupo dá 404', async () => {
    const a = clientFor(await createSession(USER_A))
    const b = clientFor(await createSession(USER_B))
    const { store, product } = await setup(a)
    const { offer } = await post(a, packOffer(product.id, store.id, '1,00'))

    expect((await history(b, offer.id)).status).toBe(404)
  })
})
