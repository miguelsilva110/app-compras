import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Category, Product, Snapshot } from '../../src/shared/types'
import {
  applyMigrations,
  clientFor,
  createSession,
  resetDatabase,
  USER_A,
  USER_B,
} from './helpers'

const DEFAULTS = [
  { name: 'Laticínios', emoji: '🥛' },
  { name: 'Proteínas', emoji: '🥩' },
  { name: 'Fruta e legumes', emoji: '🥦' },
  { name: 'Cereais e massas', emoji: '🍝' },
  { name: 'Bebidas', emoji: '🥤' },
  { name: 'Casa e higiene', emoji: '🧴' },
]

async function snapshotOf(client: ReturnType<typeof clientFor>) {
  return (await (await client.get('/api/snapshot')).json()) as Snapshot
}

describe('categorias', () => {
  beforeAll(applyMigrations)
  beforeEach(resetDatabase)

  it('um utilizador novo recebe as seis categorias iniciais', async () => {
    const a = clientFor(await createSession(USER_A))

    const { categories } = await snapshotOf(a)

    expect(categories.map(({ name, emoji }) => ({ name, emoji }))).toEqual(
      [...DEFAULTS].sort((x, y) => x.name.toLowerCase().localeCompare(y.name.toLowerCase())),
    )
  })

  it('iniciar sessão outra vez não repõe categorias apagadas', async () => {
    const a = clientFor(await createSession(USER_A))
    const [first] = (await snapshotOf(a)).categories
    await a.del(`/api/categories/${first!.id}`)

    const again = clientFor(await createSession(USER_A))

    const { categories } = await snapshotOf(again)
    expect(categories).toHaveLength(5)
    expect(categories.some((c) => c.id === first!.id)).toBe(false)
  })

  it('cria, renomeia e apaga uma categoria', async () => {
    const a = clientFor(await createSession(USER_A))

    const created = await a.post('/api/categories', { name: 'Congelados', emoji: '🧊' })
    expect(created.status).toBe(201)
    const category = (await created.json()) as Category
    expect(category).toEqual({ id: expect.any(String), name: 'Congelados', emoji: '🧊' })

    const renamed = await a.patch(`/api/categories/${category.id}`, { name: 'Gelados', emoji: null })
    expect(renamed.status).toBe(200)
    expect(await renamed.json()).toEqual({ id: category.id, name: 'Gelados', emoji: null })
    expect((await snapshotOf(a)).categories).toContainEqual({ id: category.id, name: 'Gelados', emoji: null })

    const removed = await a.del(`/api/categories/${category.id}`)
    expect(removed.status).toBe(200)
    expect((await snapshotOf(a)).categories.some((c) => c.id === category.id)).toBe(false)
    expect((await a.del(`/api/categories/${category.id}`)).status).toBe(404)
  })

  it('recusa nome repetido sem contar maiúsculas e acentos', async () => {
    const a = clientFor(await createSession(USER_A))

    const res = await a.post('/api/categories', { name: 'Laticinios' })

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'Já existe uma categoria com esse nome.' })

    const other = (await (await a.post('/api/categories', { name: 'Outra' })).json()) as Category
    const patch = await a.patch(`/api/categories/${other.id}`, { name: 'BEBIDAS' })
    expect(patch.status).toBe(409)
  })

  it('recusa emoji inválido', async () => {
    const a = clientFor(await createSession(USER_A))

    expect((await a.post('/api/categories', { name: 'Extra', emoji: 'leite' })).status).toBe(400)
    expect((await a.post('/api/categories', { name: 'Extra', emoji: '🥛🥛' })).status).toBe(400)
    const product = (await (await a.post('/api/products', { name: 'Arroz', kind: 'weight' })).json()) as Product
    expect((await a.patch(`/api/products/${product.id}`, { emoji: 'x' })).status).toBe(400)
  })

  it('apagar uma categoria deixa os produtos sem categoria', async () => {
    const a = clientFor(await createSession(USER_A))
    const [category] = (await snapshotOf(a)).categories
    const created = await a.post('/api/products', { name: 'Leite', kind: 'volume', categoryId: category!.id })
    expect(created.status).toBe(201)
    const product = (await created.json()) as Product
    expect(product.categoryId).toBe(category!.id)

    await a.del(`/api/categories/${category!.id}`)

    const after = (await snapshotOf(a)).products.find((p) => p.id === product.id)
    expect(after?.categoryId).toBeNull()
  })

  it('um produto só aceita categoria do próprio grupo', async () => {
    const a = clientFor(await createSession(USER_A))
    const b = clientFor(await createSession(USER_B))
    const [foreign] = (await snapshotOf(b)).categories

    const res = await a.post('/api/products', { name: 'Leite', kind: 'volume', categoryId: foreign!.id })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Categoria inválida.' })

    const product = (await (await a.post('/api/products', { name: 'Arroz', kind: 'weight' })).json()) as Product
    const patch = await a.patch(`/api/products/${product.id}`, { categoryId: foreign!.id })
    expect(patch.status).toBe(400)
    expect(await patch.json()).toEqual({ error: 'Categoria inválida.' })
  })

  it('PATCH de produto muda só categoryId ou emoji sem exigir name', async () => {
    const a = clientFor(await createSession(USER_A))
    const [category] = (await snapshotOf(a)).categories
    const product = (await (await a.post('/api/products', { name: 'Arroz', kind: 'weight' })).json()) as Product
    expect(product).toEqual({ id: expect.any(String), name: 'Arroz', kind: 'weight', categoryId: null, emoji: null })

    const withCategory = await a.patch(`/api/products/${product.id}`, { categoryId: category!.id })
    expect(withCategory.status).toBe(200)
    expect(await withCategory.json()).toEqual({ ...product, categoryId: category!.id })

    const withEmoji = await a.patch(`/api/products/${product.id}`, { emoji: '🍚' })
    expect(await withEmoji.json()).toEqual({ ...product, categoryId: category!.id, emoji: '🍚' })

    const cleared = await a.patch(`/api/products/${product.id}`, { categoryId: null, emoji: null })
    expect(await cleared.json()).toEqual(product)

    expect((await a.patch(`/api/products/${product.id}`, {})).status).toBe(400)
  })

  it('PATCH de categoria é parcial: só nome mantém o emoji, só emoji mantém o nome, null limpa', async () => {
    const a = clientFor(await createSession(USER_A))
    const category = (await (await a.post('/api/categories', { name: 'Congelados', emoji: '🧊' })).json()) as Category

    const renamed = await a.patch(`/api/categories/${category.id}`, { name: 'Gelados' })
    expect(await renamed.json()).toEqual({ id: category.id, name: 'Gelados', emoji: '🧊' })

    const emojiOnly = await a.patch(`/api/categories/${category.id}`, { emoji: '🍦' })
    expect(await emojiOnly.json()).toEqual({ id: category.id, name: 'Gelados', emoji: '🍦' })

    const cleared = await a.patch(`/api/categories/${category.id}`, { emoji: null })
    expect(await cleared.json()).toEqual({ id: category.id, name: 'Gelados', emoji: null })

    expect((await a.patch(`/api/categories/${category.id}`, {})).status).toBe(400)
  })

  it('outro grupo recebe 404 ao editar ou apagar a categoria, mesmo com nome em conflito', async () => {
    const a = clientFor(await createSession(USER_A))
    const b = clientFor(await createSession(USER_B))
    const category = (await (await a.post('/api/categories', { name: 'Congelados' })).json()) as Category

    expect((await b.patch(`/api/categories/${category.id}`, { name: 'Bebidas' })).status).toBe(404)
    expect((await b.del(`/api/categories/${category.id}`)).status).toBe(404)
    expect((await snapshotOf(a)).categories.some((c) => c.id === category.id)).toBe(true)
  })
})
