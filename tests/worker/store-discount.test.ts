import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Snapshot, Store } from '../../src/shared/types'
import { applyMigrations, clientFor, createSession, resetDatabase, USER_A, USER_B } from './helpers'

const json = async <T>(res: Response) => (await res.json()) as T

beforeAll(applyMigrations)
beforeEach(resetDatabase)

describe('desconto da loja', () => {
  it('grava, aparece no snapshot e remove', async () => {
    const a = clientFor(await createSession(USER_A))
    const store = await json<Store>(await a.post('/api/stores', { name: 'Continente' }))
    expect((await json<Snapshot>(await a.get('/api/snapshot'))).stores[0]).toEqual({ id: store.id, name: 'Continente' })

    const res = await a.put(`/api/stores/${store.id}/discount`, { percent: 15, until: '2026-12-31', note: 'cartão' })
    expect(res.status).toBe(200)
    expect((await json<Snapshot>(await a.get('/api/snapshot'))).stores[0]).toEqual({
      id: store.id,
      name: 'Continente',
      discount: { percent: 15, until: '2026-12-31', note: 'cartão' },
    })

    await a.put(`/api/stores/${store.id}/discount`, { percent: null })
    expect((await json<Snapshot>(await a.get('/api/snapshot'))).stores[0]).toEqual({ id: store.id, name: 'Continente' })
  })

  it('valida percentagem e data', async () => {
    const a = clientFor(await createSession(USER_A))
    const store = await json<Store>(await a.post('/api/stores', { name: 'Lidl' }))
    for (const body of [{ percent: 0 }, { percent: 95 }, { percent: 'x' }, { percent: 10, until: '31-12-2026' }, { percent: 10, until: '2026-13-45' }]) {
      expect((await a.put(`/api/stores/${store.id}/discount`, body)).status).toBe(400)
    }
  })

  it('outro grupo não altera a loja', async () => {
    const a = clientFor(await createSession(USER_A))
    const b = clientFor(await createSession(USER_B))
    const store = await json<Store>(await a.post('/api/stores', { name: 'Lidl' }))
    expect((await b.put(`/api/stores/${store.id}/discount`, { percent: 10 })).status).toBe(404)
  })
})
