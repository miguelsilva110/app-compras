import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Product, Snapshot } from '../../src/shared/types'
import { app, applyMigrations, clientFor, createSession, resetDatabase, USER_A, USER_B } from './helpers'
import { env } from 'cloudflare:workers'

type Client = ReturnType<typeof clientFor>

// 1x1 JPEG
const JPEG_B64 = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='
const json = async <T>(res: Response) => (await res.json()) as T
const product = async (c: Client, name = 'Leite') => json<Product>(await c.post('/api/products', { name, kind: 'volume' }))
const snapshot = async (c: Client) => json<Snapshot>(await c.get('/api/snapshot'))
const raw = (session: string, path: string) => app.request(`http://example.com${path}`, { headers: { cookie: `session=${session}` } }, env)

beforeAll(applyMigrations)
beforeEach(resetDatabase)

describe('fotos dos produtos', () => {
  it('guarda a foto, devolve os bytes com cache longa e marca photoVersion no snapshot', async () => {
    const session = await createSession(USER_A)
    const a = clientFor(session)
    const p = await product(a)
    expect((await snapshot(a)).products[0]?.photoVersion).toBeUndefined()

    const put = await a.put(`/api/products/${p.id}/photo`, { mime: 'image/jpeg', data: JPEG_B64 })
    expect(put.status).toBe(200)
    const { photoVersion } = await json<{ photoVersion: string }>(put)

    expect((await snapshot(a)).products[0]?.photoVersion).toBe(photoVersion)
    const res = await raw(session, `/api/products/${p.id}/photo`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    expect(res.headers.get('cache-control')).toContain('immutable')
    const bytes = new Uint8Array(await res.arrayBuffer())
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xff, 0xd8, 0xff])
  })

  it('substituir muda a versão, e apagar remove a foto', async () => {
    const a = clientFor(await createSession(USER_A))
    const p = await product(a)
    const first = await json<{ photoVersion: string }>(await a.put(`/api/products/${p.id}/photo`, { mime: 'image/jpeg', data: JPEG_B64 }))
    await new Promise((r) => setTimeout(r, 5))
    const second = await json<{ photoVersion: string }>(await a.put(`/api/products/${p.id}/photo`, { mime: 'image/webp', data: JPEG_B64 }))
    expect(second.photoVersion).not.toBe(first.photoVersion)

    expect((await a.del(`/api/products/${p.id}/photo`)).status).toBe(200)
    expect((await a.get(`/api/products/${p.id}/photo`)).status).toBe(404)
    expect((await snapshot(a)).products[0]?.photoVersion).toBeUndefined()
    expect((await a.del(`/api/products/${p.id}/photo`)).status).toBe(404)
  })

  it('recusa formato, base64 inválido, vazio e demasiado grande', async () => {
    const a = clientFor(await createSession(USER_A))
    const p = await product(a)
    const put = (body: unknown) => a.put(`/api/products/${p.id}/photo`, body)
    expect((await put({ mime: 'image/gif', data: JPEG_B64 })).status).toBe(400)
    expect((await put({ mime: 'image/jpeg', data: 'não é base64!' })).status).toBe(400)
    expect((await put({ mime: 'image/jpeg', data: '' })).status).toBe(400)
    expect((await put({ mime: 'image/jpeg', data: 'A'.repeat(150_001) })).status).toBe(400)
    expect((await snapshot(a)).products[0]?.photoVersion).toBeUndefined()
  })

  it('outro grupo não vê, não grava e não apaga a foto', async () => {
    const sessionA = await createSession(USER_A)
    const a = clientFor(sessionA)
    const b = clientFor(await createSession(USER_B))
    const p = await product(a)
    await a.put(`/api/products/${p.id}/photo`, { mime: 'image/jpeg', data: JPEG_B64 })

    expect((await b.get(`/api/products/${p.id}/photo`)).status).toBe(404)
    expect((await b.put(`/api/products/${p.id}/photo`, { mime: 'image/jpeg', data: JPEG_B64 })).status).toBe(404)
    expect((await b.del(`/api/products/${p.id}/photo`)).status).toBe(404)
    expect((await a.get(`/api/products/${p.id}/photo`)).status).toBe(200)
  })

  it('apagar o produto apaga a foto', async () => {
    const a = clientFor(await createSession(USER_A))
    const p = await product(a)
    await a.put(`/api/products/${p.id}/photo`, { mime: 'image/jpeg', data: JPEG_B64 })
    await a.del(`/api/products/${p.id}`)
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM product_photos').first<{ n: number }>()
    expect(row?.n).toBe(0)
  })

  it('juntar passa a foto da origem se o destino não tem, e mantém a do destino se tem', async () => {
    const a = clientFor(await createSession(USER_A))
    const [one, two, three, four] = [await product(a, 'A'), await product(a, 'B'), await product(a, 'C'), await product(a, 'D')]
    const put = (id: string) => a.put(`/api/products/${id}/photo`, { mime: 'image/jpeg', data: JPEG_B64 })
    await put(one!.id)
    await a.post(`/api/products/${one!.id}/merge`, { intoId: two!.id })
    expect((await a.get(`/api/products/${two!.id}/photo`)).status).toBe(200)

    await put(three!.id)
    const keep = await json<{ photoVersion: string }>(await put(four!.id))
    await a.post(`/api/products/${three!.id}/merge`, { intoId: four!.id })
    expect((await snapshot(a)).products.find((p) => p.id === four!.id)?.photoVersion).toBe(keep.photoVersion)
  })
})
