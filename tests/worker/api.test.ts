import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Choice, ListItem, Offer, Product, Snapshot, Store } from '../../src/shared/types'
import { choices, listItems, offers, stores } from '../../src/worker/db/schema'
import { app, applyMigrations, clientFor, createSession, db, resetDatabase, USER_A, USER_B } from './helpers'
import type { Client } from './helpers'

let a: Client
let b: Client

beforeAll(applyMigrations)

beforeEach(async () => {
  await resetDatabase()
  a = clientFor(await createSession(USER_A))
  b = clientFor(await createSession(USER_B))
})

async function created<T>(pending: Response | Promise<Response>, status = 201): Promise<T> {
  const res = await pending
  expect(res.status).toBe(status)
  return (await res.json()) as T
}

const newStore = (client: Client, name = 'Continente') => created<Store>(client.post('/api/stores', { name }))

const newProduct = (client: Client, name = 'Arroz', kind: Product['kind'] = 'weight') =>
  created<Product>(client.post('/api/products', { name, kind }))

type OfferBody = Record<string, unknown>

async function newOffer(client: Client, productId: string, storeId: string, extra: OfferBody = {}) {
  const res = await client.post('/api/offers', {
    productId,
    storeId,
    brand: 'Cigala',
    priceMode: 'pack',
    price: '0,95',
    packQty: 500,
    packUnit: 'g',
    ...extra,
  })
  return created<{ offer: Offer; created: boolean }>(res)
}

async function snapshot(client: Client) {
  const res = await client.get('/api/snapshot')
  expect(res.status).toBe(200)
  return (await res.json()) as Snapshot
}

async function errorOf(res: Response, status: number) {
  expect(res.status).toBe(status)
  const body = (await res.json()) as { error: string }
  expect(typeof body.error).toBe('string')
  return body.error
}

describe('proteção das rotas', () => {
  it('sem sessão devolve 401 em todas as rotas de dados', async () => {
    const anon = clientFor('desconhecido')
    expect((await anon.get('/api/snapshot')).status).toBe(401)
    expect((await anon.post('/api/stores', { name: 'X' })).status).toBe(401)
    expect((await anon.put('/api/choices/p1', { kind: 'cheapest' })).status).toBe(401)
    expect((await anon.del('/api/list/bought')).status).toBe(401)
  })

  it('pedido de escrita sem Content-Type JSON devolve 415 e não grava nada', async () => {
    const session = await createSession(USER_A)
    for (const contentType of ['text/plain', 'application/x-www-form-urlencoded', undefined]) {
      const res = await app.request(
        'http://example.com/api/stores',
        {
          method: 'POST',
          headers: { cookie: `session=${session}`, ...(contentType ? { 'content-type': contentType } : {}) },
          body: JSON.stringify({ name: 'Lidl' }),
        },
        env,
      )
      await errorOf(res, 415)
    }
    expect(await db.select().from(stores)).toHaveLength(0)
  })

  it('DELETE com corpo que não é JSON devolve 415 e DELETE sem corpo passa', async () => {
    const session = await createSession(USER_A)
    const store = await newStore(a)
    const res = await app.request(
      `http://example.com/api/stores/${store.id}`,
      { method: 'DELETE', headers: { cookie: `session=${session}`, 'content-type': 'text/plain' }, body: 'x' },
      env,
    )
    await errorOf(res, 415)
    expect((await a.del(`/api/stores/${store.id}`)).status).toBe(200)
  })

  it('aceita application/json com charset', async () => {
    const session = await createSession(USER_A)
    const res = await app.request(
      'http://example.com/api/stores',
      {
        method: 'POST',
        headers: { cookie: `session=${session}`, 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ name: 'Lidl' }),
      },
      env,
    )
    expect(res.status).toBe(201)
  })

  it('JSON malformado devolve 400 em português', async () => {
    const session = await createSession(USER_A)
    const res = await app.request(
      'http://example.com/api/stores',
      { method: 'POST', headers: { cookie: `session=${session}`, 'content-type': 'application/json' }, body: '{nome:' },
      env,
    )
    expect(await errorOf(res, 400)).toBe('JSON inválido.')
  })

  it('corpo que não é um objeto devolve 400', async () => {
    await errorOf(await a.post('/api/stores', [1, 2]), 400)
    await errorOf(await a.post('/api/stores', null), 400)
  })

  it('erro inesperado devolve 500 sem expor detalhes', async () => {
    const session = await createSession(USER_A)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = {
      ...env,
      DB: {
        prepare() {
          throw new Error('segredo interno')
        },
      },
    }
    const res = await app.request('http://example.com/api/snapshot', { headers: { cookie: `session=${session}` } }, broken)
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Erro interno' })
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })
})

describe('lojas', () => {
  it('cria, renomeia e apaga uma loja', async () => {
    const store = await newStore(a, '  Lidl ')
    expect(store.name).toBe('Lidl')
    expect(store.id).toBeTruthy()

    const renamed = await created<Store>(a.patch(`/api/stores/${store.id}`, { name: 'Lidl Benfica' }), 200)
    expect(renamed).toEqual({ id: store.id, name: 'Lidl Benfica' })

    expect((await a.del(`/api/stores/${store.id}`)).status).toBe(200)
    expect((await snapshot(a)).stores).toEqual([])
  })

  it('nome vazio devolve 400', async () => {
    expect(await errorOf(await a.post('/api/stores', { name: '   ' }), 400)).toBe('Indique um nome.')
  })

  it('utilizador B recebe 404 ao alterar ou apagar loja do A', async () => {
    const store = await newStore(a)
    await errorOf(await b.patch(`/api/stores/${store.id}`, { name: 'Roubada' }), 404)
    await errorOf(await b.del(`/api/stores/${store.id}`), 404)
    expect((await snapshot(a)).stores).toEqual([store])
  })

  it('apagar uma loja apaga as suas ofertas', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    await newOffer(a, product.id, store.id)
    await a.del(`/api/stores/${store.id}`)
    expect((await snapshot(a)).offers).toEqual([])
    expect((await snapshot(a)).products).toEqual([product])
  })
})

describe('produtos', () => {
  it('cria, altera e apaga um produto', async () => {
    const product = await newProduct(a, 'Leite', 'volume')
    expect(product).toMatchObject({ name: 'Leite', kind: 'volume' })

    const renamed = await created<Product>(a.patch(`/api/products/${product.id}`, { name: 'Leite meio-gordo' }), 200)
    expect(renamed).toEqual({ id: product.id, name: 'Leite meio-gordo', kind: 'volume', categoryId: null, emoji: null })

    expect((await a.del(`/api/products/${product.id}`)).status).toBe(200)
    expect((await snapshot(a)).products).toEqual([])
  })

  it('tipo inválido e nome vazio devolvem 400', async () => {
    await errorOf(await a.post('/api/products', { name: 'Arroz', kind: 'peso' }), 400)
    await errorOf(await a.post('/api/products', { name: '', kind: 'weight' }), 400)
    await errorOf(await a.patch('/api/products/qualquer', {}), 400)
  })

  it('não deixa mudar o tipo se houver ofertas com unidade incompatível', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    await newOffer(a, product.id, store.id)
    await errorOf(await a.patch(`/api/products/${product.id}`, { kind: 'volume' }), 400)
    expect((await snapshot(a)).products[0]?.kind).toBe('weight')
  })

  it('não deixa mudar o tipo se a única oferta for por kg (sem embalagem)', async () => {
    const store = await newStore(a)
    const product = await newProduct(a, 'Maçã', 'weight')
    await created<{ offer: Offer; created: boolean }>(
      a.post('/api/offers', { productId: product.id, storeId: store.id, brand: 'Granel', priceMode: 'per_base', price: '2,49' }),
    )
    const message = await errorOf(await a.patch(`/api/products/${product.id}`, { kind: 'count' }), 400)
    expect(message).toBe('Não é possível mudar o tipo de um produto que já tem ofertas.')
    expect((await snapshot(a)).products[0]?.kind).toBe('weight')
  })

  it('muda o tipo de um produto sem ofertas', async () => {
    const product = await newProduct(a, 'Arroz', 'weight')
    const updated = await created<Product>(a.patch(`/api/products/${product.id}`, { kind: 'count' }), 200)
    expect(updated).toEqual({ id: product.id, name: 'Arroz', kind: 'count', categoryId: null, emoji: null })
  })

  it('renomear um produto com ofertas (mesmo tipo) continua a funcionar', async () => {
    const store = await newStore(a)
    const product = await newProduct(a, 'Arroz', 'weight')
    await newOffer(a, product.id, store.id)
    const renamed = await created<Product>(a.patch(`/api/products/${product.id}`, { name: 'Arroz agulha', kind: 'weight', categoryId: null, emoji: null }), 200)
    expect(renamed).toEqual({ id: product.id, name: 'Arroz agulha', kind: 'weight', categoryId: null, emoji: null })
  })

  it('utilizador B recebe 404 ao alterar ou apagar produto do A', async () => {
    const product = await newProduct(a)
    await errorOf(await b.patch(`/api/products/${product.id}`, { name: 'Roubado' }), 404)
    await errorOf(await b.del(`/api/products/${product.id}`), 404)
    expect((await snapshot(a)).products).toEqual([product])
  })

  it('apagar um produto apaga ofertas, escolha e itens da lista', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    const { offer } = await newOffer(a, product.id, store.id)
    await a.put(`/api/choices/${product.id}`, { kind: 'offer', offerId: offer.id })
    await a.post('/api/list', { productId: product.id, qty: 2 })

    expect((await a.del(`/api/products/${product.id}`)).status).toBe(200)

    expect(await snapshot(a)).toEqual({ stores: [store], categories: expect.any(Array), products: [], offers: [], choices: [], listItems: [] })
    expect(await db.select().from(offers)).toHaveLength(0)
    expect(await db.select().from(choices)).toHaveLength(0)
    expect(await db.select().from(listItems)).toHaveLength(0)
  })
})

describe('ofertas', () => {
  it('cria oferta e calcula 190 cêntimos por kg para 500 g a 0,95', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    const res = await a.post('/api/offers', {
      productId: product.id,
      storeId: store.id,
      brand: 'Cigala',
      priceMode: 'pack',
      price: '0,95',
      packQty: 500,
      packUnit: 'g',
      nutrition: { energyKcal: 350 },
      quality: 4,
      notes: 'Grão longo',
    })
    const { offer, created: isNew } = await created<{ offer: Offer; created: boolean }>(res)
    expect(isNew).toBe(true)
    expect(offer).toMatchObject({
      productId: product.id,
      storeId: store.id,
      brand: 'Cigala',
      packQty: 500,
      packUnit: 'g',
      priceMode: 'pack',
      priceCents: 95,
      pricePerBaseCents: 190,
      nutrition: { energyKcal: 350 },
      quality: 4,
      notes: 'Grão longo',
    })
    expect(new Date(offer.updatedAt).toISOString()).toBe(offer.updatedAt)
    expect(Object.keys(offer)).not.toContain('userId')
    expect(Object.keys(offer)).not.toContain('brandNorm')

    const [row] = await db.select().from(offers).where(eq(offers.id, offer.id))
    expect(row).toMatchObject({ brandNorm: 'cigala', packQtyBase: 0.5 })
  })

  it('oferta em ml num produto de peso devolve 400', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    const res = await a.post('/api/offers', {
      productId: product.id,
      storeId: store.id,
      brand: 'Cigala',
      priceMode: 'pack',
      price: '0,95',
      packQty: 500,
      packUnit: 'ml',
    })
    await errorOf(res, 400)
    expect((await snapshot(a)).offers).toEqual([])
  })

  it('quantidade 0 devolve 400', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    const res = await a.post('/api/offers', {
      productId: product.id,
      storeId: store.id,
      brand: 'Cigala',
      priceMode: 'pack',
      price: '0,95',
      packQty: 0,
      packUnit: 'g',
    })
    expect(await errorOf(res, 400)).toBe('A quantidade tem de ser maior que zero.')
  })

  it('quantidade minúscula que dá preço por base infinito devolve 400', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    const res = await a.send('POST', '/api/offers', {
      productId: product.id,
      storeId: store.id,
      brand: 'Cigala',
      priceMode: 'pack',
      price: '0,95',
      packQty: 1e-320,
      packUnit: 'g',
    })
    await errorOf(res, 400)
    expect((await snapshot(a)).offers).toEqual([])
  })

  it('preço "1,89" é aceite', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    const { offer } = await newOffer(a, product.id, store.id, { price: '1,89', packQty: 1, packUnit: 'kg' })
    expect(offer.priceCents).toBe(189)
    expect(offer.pricePerBaseCents).toBe(189)
  })

  it('preço inválido devolve 400', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    const res = await a.post('/api/offers', {
      productId: product.id,
      storeId: store.id,
      brand: 'X',
      priceMode: 'pack',
      price: 'abc',
      packQty: 1,
      packUnit: 'kg',
    })
    await errorOf(res, 400)
  })

  it('mesma oferta com marca "MIMOSA " atualiza o preço e os campos enviados em vez de duplicar', async () => {
    const store = await newStore(a)
    const product = await newProduct(a, 'Leite', 'volume')
    const first = await newOffer(a, product.id, store.id, {
      brand: 'Mimosa',
      price: '0,90',
      packQty: 1,
      packUnit: 'l',
      quality: 3,
      notes: 'antiga',
    })
    expect(first.created).toBe(true)

    const res = await a.post('/api/offers', {
      productId: product.id,
      storeId: store.id,
      brand: 'MIMOSA ',
      priceMode: 'pack',
      price: '0,85',
      packQty: 1000,
      packUnit: 'ml',
      nutrition: { fat: 1.6 },
      quality: 5,
      notes: 'nova',
    })
    const second = await created<{ offer: Offer; created: boolean }>(res, 200)
    expect(second.created).toBe(false)
    expect(second.offer).toMatchObject({
      id: first.offer.id,
      brand: 'Mimosa',
      priceCents: 85,
      pricePerBaseCents: 85,
      nutrition: { fat: 1.6 },
      quality: 5,
      notes: 'nova',
    })
    expect(second.offer.updatedAt >= first.offer.updatedAt).toBe(true)
    expect((await snapshot(a)).offers).toHaveLength(1)
  })

  it('segundo POST sem nutrição, qualidade e observações mantém os valores guardados', async () => {
    const store = await newStore(a)
    const product = await newProduct(a, 'Leite', 'volume')
    const first = await newOffer(a, product.id, store.id, {
      brand: 'Mimosa',
      price: '0,90',
      packQty: 1,
      packUnit: 'l',
      nutrition: { fat: 1.6, protein: 3.2 },
      quality: 4,
      notes: 'o das embalagens verdes',
    })

    const res = await a.post('/api/offers', {
      productId: product.id,
      storeId: store.id,
      brand: 'Mimosa',
      priceMode: 'pack',
      price: '0,79',
      packQty: 1,
      packUnit: 'l',
    })
    const second = await created<{ offer: Offer; created: boolean }>(res, 200)
    expect(second.created).toBe(false)
    expect(second.offer).toMatchObject({
      id: first.offer.id,
      priceCents: 79,
      pricePerBaseCents: 79,
      nutrition: { fat: 1.6, protein: 3.2 },
      quality: 4,
      notes: 'o das embalagens verdes',
    })
    const [stored] = (await snapshot(a)).offers
    expect(stored).toMatchObject({ priceCents: 79, nutrition: { fat: 1.6, protein: 3.2 }, quality: 4, notes: 'o das embalagens verdes' })
  })

  it('segundo POST com nova qualidade atualiza só a qualidade e mantém o resto', async () => {
    const store = await newStore(a)
    const product = await newProduct(a, 'Leite', 'volume')
    await newOffer(a, product.id, store.id, {
      brand: 'Mimosa',
      price: '0,90',
      packQty: 1,
      packUnit: 'l',
      nutrition: { fat: 1.6 },
      quality: 2,
      notes: 'guardada',
    })

    const res = await a.post('/api/offers', {
      productId: product.id,
      storeId: store.id,
      brand: 'Mimosa',
      priceMode: 'pack',
      price: '0,90',
      packQty: 1,
      packUnit: 'l',
      quality: 5,
    })
    const second = await created<{ offer: Offer; created: boolean }>(res, 200)
    expect(second.offer).toMatchObject({ quality: 5, nutrition: { fat: 1.6 }, notes: 'guardada' })
  })

  it('PATCH continua a limpar nutrição, qualidade e observações quando omitidas', async () => {
    const store = await newStore(a)
    const product = await newProduct(a, 'Leite', 'volume')
    const { offer } = await newOffer(a, product.id, store.id, {
      brand: 'Mimosa',
      packQty: 1,
      packUnit: 'l',
      nutrition: { fat: 1.6 },
      quality: 2,
      notes: 'guardada',
    })
    const patched = await created<Offer>(
      a.patch(`/api/offers/${offer.id}`, {
        productId: product.id,
        storeId: store.id,
        brand: 'Mimosa',
        priceMode: 'pack',
        price: '0,95',
        packQty: 1,
        packUnit: 'l',
      }),
      200,
    )
    expect(patched).toMatchObject({ nutrition: null, quality: null, notes: '' })
  })

  it('tamanhos de embalagem diferentes são ofertas diferentes', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    await newOffer(a, product.id, store.id)
    await newOffer(a, product.id, store.id, { packQty: 1, packUnit: 'kg', price: '1,80' })
    expect((await snapshot(a)).offers).toHaveLength(2)
  })

  it('modo per_base sem packQty guarda o preço dado como preço por unidade base', async () => {
    const store = await newStore(a)
    const product = await newProduct(a, 'Maçã', 'weight')
    const res = await a.post('/api/offers', {
      productId: product.id,
      storeId: store.id,
      brand: 'Granel',
      priceMode: 'per_base',
      price: '2,49',
    })
    const { offer } = await created<{ offer: Offer; created: boolean }>(res)
    expect(offer).toMatchObject({
      priceMode: 'per_base',
      priceCents: 249,
      pricePerBaseCents: 249,
      packQty: null,
      packUnit: null,
    })
    const [row] = await db.select().from(offers).where(eq(offers.id, offer.id))
    expect(row?.packQtyBase).toBe(0)
  })

  it('modo per_base ignora packQty e packUnit enviados', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    const { offer } = await newOffer(a, product.id, store.id, {
      priceMode: 'per_base',
      price: '2,49',
      packQty: 500,
      packUnit: 'ml',
    })
    expect(offer).toMatchObject({ pricePerBaseCents: 249, packQty: null, packUnit: null })
  })

  it('não cria oferta com produto ou loja de outro utilizador', async () => {
    const storeA = await newStore(a)
    const productA = await newProduct(a)
    const storeB = await newStore(b, 'Lidl')
    const productB = await newProduct(b, 'Arroz B')
    const body = { brand: 'X', priceMode: 'pack', price: '1,00', packQty: 1, packUnit: 'kg' }

    await errorOf(await b.post('/api/offers', { ...body, productId: productA.id, storeId: storeB.id }), 400)
    await errorOf(await b.post('/api/offers', { ...body, productId: productB.id, storeId: storeA.id }), 400)
    expect(await db.select().from(offers)).toHaveLength(0)
  })

  it('o mesmo produto e loja com a mesma marca em utilizadores diferentes não colidem', async () => {
    const storeA = await newStore(a)
    const productA = await newProduct(a)
    const storeB = await newStore(b)
    const productB = await newProduct(b)
    expect((await newOffer(a, productA.id, storeA.id)).created).toBe(true)
    expect((await newOffer(b, productB.id, storeB.id)).created).toBe(true)
  })

  it('PATCH altera a oferta e recalcula o preço por unidade base', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    const { offer } = await newOffer(a, product.id, store.id)
    const res = await a.patch(`/api/offers/${offer.id}`, {
      productId: product.id,
      storeId: store.id,
      brand: 'Cigala',
      priceMode: 'pack',
      price: '1,20',
      packQty: 1,
      packUnit: 'kg',
      quality: 2,
    })
    const updated = await created<Offer>(res, 200)
    expect(updated).toMatchObject({ id: offer.id, priceCents: 120, pricePerBaseCents: 120, quality: 2, packQty: 1 })
    expect((await snapshot(a)).offers).toEqual([updated])
  })

  it('PATCH que coincide com outra oferta devolve 409', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    await newOffer(a, product.id, store.id)
    const other = await newOffer(a, product.id, store.id, { packQty: 1, packUnit: 'kg' })
    const res = await a.patch(`/api/offers/${other.offer.id}`, {
      productId: product.id,
      storeId: store.id,
      brand: 'cigala',
      priceMode: 'pack',
      price: '1,00',
      packQty: 500,
      packUnit: 'g',
    })
    await errorOf(res, 409)
  })

  it('PATCH não muda o produto da oferta', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    const other = await newProduct(a, 'Massa')
    const { offer } = await newOffer(a, product.id, store.id)
    const res = await a.patch(`/api/offers/${offer.id}`, {
      productId: other.id,
      storeId: store.id,
      brand: 'Cigala',
      priceMode: 'pack',
      price: '0,95',
      packQty: 500,
      packUnit: 'g',
    })
    await errorOf(res, 400)
  })

  it('utilizador B recebe 404 ao alterar oferta do A', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    const { offer } = await newOffer(a, product.id, store.id)
    const storeB = await newStore(b)
    const productB = await newProduct(b)
    const res = await b.patch(`/api/offers/${offer.id}`, {
      productId: productB.id,
      storeId: storeB.id,
      brand: 'Cigala',
      priceMode: 'pack',
      price: '0,01',
      packQty: 500,
      packUnit: 'g',
    })
    await errorOf(res, 404)
    await errorOf(await b.del(`/api/offers/${offer.id}`), 404)
    expect((await snapshot(a)).offers).toEqual([offer])
  })

  it('apaga uma oferta', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    const { offer } = await newOffer(a, product.id, store.id)
    expect((await a.del(`/api/offers/${offer.id}`)).status).toBe(200)
    expect((await snapshot(a)).offers).toEqual([])
  })
})

describe('escolhas', () => {
  it('guarda "mais barata" com offerId nulo mesmo que seja enviada uma oferta', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    const { offer } = await newOffer(a, product.id, store.id)
    const res = await a.put(`/api/choices/${product.id}`, { kind: 'cheapest', offerId: offer.id })
    expect(await created<Choice>(res, 200)).toEqual({ productId: product.id, kind: 'cheapest', offerId: null })
    expect((await snapshot(a)).choices).toEqual([{ productId: product.id, kind: 'cheapest', offerId: null }])
  })

  it('guarda uma oferta escolhida e substitui a escolha anterior', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    const first = await newOffer(a, product.id, store.id)
    const second = await newOffer(a, product.id, store.id, { brand: 'Bom Sucesso' })

    await a.put(`/api/choices/${product.id}`, { kind: 'offer', offerId: first.offer.id })
    const res = await a.put(`/api/choices/${product.id}`, { kind: 'offer', offerId: second.offer.id })
    expect(await created<Choice>(res, 200)).toEqual({ productId: product.id, kind: 'offer', offerId: second.offer.id })
    expect((await snapshot(a)).choices).toHaveLength(1)
  })

  it("PUT choice 'offer' com oferta de outro produto devolve 400", async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    const other = await newProduct(a, 'Massa')
    const { offer } = await newOffer(a, other.id, store.id)
    await errorOf(await a.put(`/api/choices/${product.id}`, { kind: 'offer', offerId: offer.id }), 400)
    expect((await snapshot(a)).choices).toEqual([])
  })

  it("PUT choice 'offer' sem offerId ou com oferta inexistente devolve 400", async () => {
    const product = await newProduct(a)
    await errorOf(await a.put(`/api/choices/${product.id}`, { kind: 'offer' }), 400)
    await errorOf(await a.put(`/api/choices/${product.id}`, { kind: 'offer', offerId: 'nao-existe' }), 400)
  })

  it('PUT choice com oferta de outro utilizador devolve 400', async () => {
    const storeA = await newStore(a)
    const productA = await newProduct(a)
    const { offer } = await newOffer(a, productA.id, storeA.id)
    const productB = await newProduct(b)
    await errorOf(await b.put(`/api/choices/${productB.id}`, { kind: 'offer', offerId: offer.id }), 400)
    expect((await snapshot(b)).choices).toEqual([])
  })

  it('utilizador B recebe 404 ao escolher para produto do A', async () => {
    const productA = await newProduct(a)
    await errorOf(await b.put(`/api/choices/${productA.id}`, { kind: 'cheapest' }), 404)
    expect((await snapshot(a)).choices).toEqual([])
  })

  it('apagar oferta escolhida deixa a escolha sem oferta e o snapshot continua válido', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    const { offer } = await newOffer(a, product.id, store.id)
    await a.put(`/api/choices/${product.id}`, { kind: 'offer', offerId: offer.id })

    expect((await a.del(`/api/offers/${offer.id}`)).status).toBe(200)

    const snap = await snapshot(a)
    expect(snap.offers).toEqual([])
    expect(snap.choices.every((c) => c.kind === 'cheapest' || snap.offers.some((o) => o.id === c.offerId))).toBe(true)
    expect(snap.products).toEqual([product])
  })
})

describe('lista', () => {
  it('adiciona, altera e apaga itens', async () => {
    const product = await newProduct(a)
    const item = await created<ListItem>(a.post('/api/list', { productId: product.id, qty: 2 }))
    expect(item).toMatchObject({ productId: product.id, qty: 2, bought: false })

    const bought = await created<ListItem>(a.patch(`/api/list/${item.id}`, { bought: true }), 200)
    expect(bought).toEqual({ ...item, bought: true })
    const more = await created<ListItem>(a.patch(`/api/list/${item.id}`, { qty: 3.5 }), 200)
    expect(more).toEqual({ ...item, bought: true, qty: 3.5 })
    expect((await snapshot(a)).listItems).toEqual([more])

    expect((await a.del(`/api/list/${item.id}`)).status).toBe(200)
    expect((await snapshot(a)).listItems).toEqual([])
  })

  it('quantidade 0 ou em falta devolve 400', async () => {
    const product = await newProduct(a)
    await errorOf(await a.post('/api/list', { productId: product.id, qty: 0 }), 400)
    await errorOf(await a.post('/api/list', { productId: product.id }), 400)
    const item = await created<ListItem>(a.post('/api/list', { productId: product.id, qty: 1 }))
    await errorOf(await a.patch(`/api/list/${item.id}`, { qty: 0 }), 400)
    await errorOf(await a.patch(`/api/list/${item.id}`, {}), 400)
  })

  it('produto de outro utilizador ou inexistente devolve 400', async () => {
    const productA = await newProduct(a)
    await errorOf(await b.post('/api/list', { productId: productA.id, qty: 1 }), 400)
    await errorOf(await b.post('/api/list', { productId: 'nao-existe', qty: 1 }), 400)
    expect(await db.select().from(listItems)).toHaveLength(0)
  })

  it('utilizador B recebe 404 ao alterar ou apagar item do A', async () => {
    const product = await newProduct(a)
    const item = await created<ListItem>(a.post('/api/list', { productId: product.id, qty: 1 }))
    await errorOf(await b.patch(`/api/list/${item.id}`, { bought: true }), 404)
    await errorOf(await b.del(`/api/list/${item.id}`), 404)
    expect((await snapshot(a)).listItems).toEqual([item])
  })

  it('DELETE /api/list/bought remove só os comprados', async () => {
    const rice = await newProduct(a, 'Arroz')
    const pasta = await newProduct(a, 'Massa')
    const milk = await newProduct(a, 'Leite', 'volume')
    const done = await created<ListItem>(a.post('/api/list', { productId: rice.id, qty: 1 }))
    const todo = await created<ListItem>(a.post('/api/list', { productId: pasta.id, qty: 1 }))
    await created<ListItem>(a.post('/api/list', { productId: milk.id, qty: 1, bought: true }))
    await a.patch(`/api/list/${done.id}`, { bought: true })

    const productB = await newProduct(b)
    const itemB = await created<ListItem>(b.post('/api/list', { productId: productB.id, qty: 1, bought: true }))

    const res = await a.del('/api/list/bought')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, removed: 2 })
    expect((await snapshot(a)).listItems).toEqual([todo])
    expect((await snapshot(b)).listItems).toEqual([itemB])
  })
})

describe('snapshot', () => {
  it('devolve todos os dados do utilizador, ordenados de forma estável', async () => {
    const lidl = await newStore(a, 'Lidl')
    const continente = await newStore(a, 'continente')
    const rice = await newProduct(a, 'Arroz')
    const milk = await newProduct(a, 'Leite', 'volume')
    const { offer } = await newOffer(a, rice.id, lidl.id)
    await a.put(`/api/choices/${rice.id}`, { kind: 'offer', offerId: offer.id })
    const first = await created<ListItem>(a.post('/api/list', { productId: milk.id, qty: 1 }))
    const second = await created<ListItem>(a.post('/api/list', { productId: rice.id, qty: 2 }))

    const snap = await snapshot(a)
    expect(snap.stores).toEqual([continente, lidl])
    expect(snap.products).toEqual([rice, milk])
    expect(snap.offers).toEqual([offer])
    expect(snap.choices).toEqual([{ productId: rice.id, kind: 'offer', offerId: offer.id }])
    expect(snap.listItems).toEqual([first, second])
    expect(await snapshot(a)).toEqual(snap)
  })

  it('utilizador B não vê dados do A no snapshot', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    const { offer } = await newOffer(a, product.id, store.id)
    await a.put(`/api/choices/${product.id}`, { kind: 'offer', offerId: offer.id })
    await a.post('/api/list', { productId: product.id, qty: 1 })

    expect(await snapshot(b)).toEqual({ stores: [], categories: expect.any(Array), products: [], offers: [], choices: [], listItems: [] })
    expect((await snapshot(a)).offers).toHaveLength(1)
  })

  it('o tipo da base de dados não vaza para o snapshot', async () => {
    const store = await newStore(a)
    const product = await newProduct(a)
    await newOffer(a, product.id, store.id)
    const snap = await snapshot(a)
    expect(Object.keys(snap.stores[0] ?? {}).sort()).toEqual(['id', 'name'])
    expect(Object.keys(snap.products[0] ?? {}).sort()).toEqual(['categoryId', 'emoji', 'id', 'kind', 'name'])
    expect(Object.keys(snap.offers[0] ?? {}).sort()).toEqual(
      [
        'brand',
        'id',
        'notes',
        'nutrition',
        'packQty',
        'packUnit',
        'priceCents',
        'priceMode',
        'pricePerBaseCents',
        'priceChangedAt',
        'previousPriceCents',
        'productId',
        'quality',
        'storeId',
        'updatedAt',
      ].sort(),
    )
  })
})
