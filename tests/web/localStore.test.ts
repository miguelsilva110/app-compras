import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, OfflineError, REQUEST_TIMEOUT_MS, UnauthorizedError, api } from '../../src/web/api'
import {
  clearLocalSnapshot,
  loadLocalSnapshot,
  mutate,
  mutateWithStatus,
  refreshSnapshot,
  saveLocalSnapshot,
} from '../../src/web/localStore'
import type { Snapshot } from '../../src/shared/types'

const emptySnapshot: Snapshot = { stores: [], categories: [], products: [], offers: [], choices: [], listItems: [] }
const oldSnapshot: Snapshot = { ...emptySnapshot, stores: [{ id: 's1', name: 'Continente' }] }
const newSnapshot: Snapshot = {
  ...emptySnapshot,
  stores: [
    { id: 's1', name: 'Continente' },
    { id: 's2', name: 'Lidl' },
  ],
}

const json = (body: unknown, status = 200) => Response.json(body, { status })

const fetchMock = vi.fn<typeof fetch>()

beforeEach(async () => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  await clearLocalSnapshot()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const hangUntilAborted = (_input: RequestInfo | URL, init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
  })

describe('localStore', () => {
  it('guarda e lê o snapshot', async () => {
    expect(await loadLocalSnapshot()).toBeNull()
    await saveLocalSnapshot(newSnapshot)
    expect(await loadLocalSnapshot()).toEqual(newSnapshot)
  })

  it('clearLocalSnapshot apaga a cópia local', async () => {
    await saveLocalSnapshot(newSnapshot)
    await clearLocalSnapshot()
    expect(await loadLocalSnapshot()).toBeNull()
  })
})

describe('refreshSnapshot', () => {
  it('vai buscar à API, guarda e devolve o snapshot', async () => {
    fetchMock.mockResolvedValueOnce(json(newSnapshot))
    expect(await refreshSnapshot()).toEqual(newSnapshot)
    expect(fetchMock).toHaveBeenCalledWith('/api/snapshot', expect.objectContaining({ method: 'GET', credentials: 'same-origin' }))
    expect(await loadLocalSnapshot()).toEqual(newSnapshot)
  })

  it('sem resposta a tempo devolve a cópia local', async () => {
    await saveLocalSnapshot(oldSnapshot)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    fetchMock.mockImplementationOnce(hangUntilAborted)
    const pending = refreshSnapshot()
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS)
    expect(await pending).toEqual(oldSnapshot)
  })

  it('offline devolve a cópia local', async () => {
    await saveLocalSnapshot(oldSnapshot)
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await refreshSnapshot()).toEqual(oldSnapshot)
  })

  it('sem cópia e sem rede lança OfflineError', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(refreshSnapshot()).rejects.toBeInstanceOf(OfflineError)
  })

  it('401 lança UnauthorizedError e mantém a cópia local', async () => {
    await saveLocalSnapshot(oldSnapshot)
    fetchMock.mockResolvedValueOnce(json({ error: 'Sessão inválida' }, 401))
    await expect(refreshSnapshot()).rejects.toBeInstanceOf(UnauthorizedError)
    expect(await loadLocalSnapshot()).toEqual(oldSnapshot)
  })
})

describe('mutate', () => {
  it('offline lança OfflineError e não altera a cópia', async () => {
    await saveLocalSnapshot(oldSnapshot)
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const error = await mutate('POST', '/api/stores', { name: 'Lidl' }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(OfflineError)
    expect((error as OfflineError).message).toBe('Sem ligação. Não foi possível gravar.')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(await loadLocalSnapshot()).toEqual(oldSnapshot)
  })

  it('com sucesso atualiza a cópia', async () => {
    await saveLocalSnapshot(oldSnapshot)
    fetchMock.mockResolvedValueOnce(json({ id: 's2', name: 'Lidl' }, 201)).mockResolvedValueOnce(json(newSnapshot))
    const result = await mutate<{ id: string; name: string }>('POST', '/api/stores', { name: 'Lidl' })
    expect(result).toEqual({ id: 's2', name: 'Lidl' })
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/stores',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Lidl' }),
      }),
    )
    expect(await loadLocalSnapshot()).toEqual(newSnapshot)
  })

  it('se a gravação passou mas o refresh falha por rede, devolve o resultado e mantém a cópia', async () => {
    await saveLocalSnapshot(oldSnapshot)
    fetchMock
      .mockResolvedValueOnce(json({ ok: true }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await mutate('DELETE', '/api/stores/s1')).toEqual({ ok: true })
    expect(await loadLocalSnapshot()).toEqual(oldSnapshot)
  })

  it('se a gravação passou mas o refresh devolve 500, devolve o resultado e mantém a cópia', async () => {
    await saveLocalSnapshot(oldSnapshot)
    fetchMock
      .mockResolvedValueOnce(json({ ok: true }))
      .mockResolvedValueOnce(json({ error: 'Erro interno' }, 500))
    expect(await mutate('DELETE', '/api/stores/s1')).toEqual({ ok: true })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(await loadLocalSnapshot()).toEqual(oldSnapshot)
  })

  it('se a gravação passou mas o refresh devolve 401, devolve o resultado e mantém a cópia', async () => {
    await saveLocalSnapshot(oldSnapshot)
    fetchMock
      .mockResolvedValueOnce(json({ ok: true }))
      .mockResolvedValueOnce(json({ error: 'Sessão inválida' }, 401))
    expect(await mutate('DELETE', '/api/stores/s1')).toEqual({ ok: true })
    expect(await loadLocalSnapshot()).toEqual(oldSnapshot)
  })

  it('se a gravação não responde a tempo, lança OfflineError com mensagem cautelosa e não faz refresh', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    fetchMock.mockImplementationOnce(hangUntilAborted)
    const pending = mutate('POST', '/api/stores', { name: 'Lidl' }).catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS)
    const error = await pending
    expect(error).toBeInstanceOf(OfflineError)
    expect((error as OfflineError).message).toBe('Sem ligação. A gravação pode não ter sido feita.')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('401 lança UnauthorizedError', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'Sessão inválida' }, 401))
    await expect(mutate('POST', '/api/stores', { name: 'Lidl' })).rejects.toBeInstanceOf(UnauthorizedError)
  })

  it('400 lança ApiError com a mensagem do servidor e não atualiza a cópia', async () => {
    await saveLocalSnapshot(oldSnapshot)
    fetchMock.mockResolvedValueOnce(json({ error: 'Nome obrigatório' }, 400))
    const error = await mutate('POST', '/api/stores', { name: '' }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 400, message: 'Nome obrigatório' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(await loadLocalSnapshot()).toEqual(oldSnapshot)
  })
})

describe('api', () => {
  it('get offline lança OfflineError com mensagem de leitura', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(api.get('/api/snapshot')).rejects.toMatchObject({ name: 'OfflineError', message: 'Sem ligação.' })
  })

  it('get sem resposta a tempo lança OfflineError com mensagem de leitura', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    fetchMock.mockImplementationOnce(hangUntilAborted)
    const pending = api.get('/api/snapshot').catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS)
    expect(await pending).toMatchObject({ name: 'OfflineError', message: 'Sem ligação.' })
  })

  it('o pedido leva um sinal de abortar e não aborta antes do limite', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    fetchMock.mockImplementationOnce(hangUntilAborted)
    const pending = api.get('/api/snapshot').catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1)
    const signal = fetchMock.mock.calls[0]?.[1]?.signal
    expect(signal).toBeInstanceOf(AbortSignal)
    expect(signal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await pending).toBeInstanceOf(OfflineError)
  })

  it('401 lança UnauthorizedError', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'Sessão inválida' }, 401))
    await expect(api.get('/api/snapshot')).rejects.toBeInstanceOf(UnauthorizedError)
  })

  it('erro sem corpo JSON usa mensagem por omissão em pt-PT', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<h1>Bad gateway</h1>', { status: 502 }))
    const error = await api.get('/api/snapshot').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 502, message: 'Ocorreu um erro. Tente novamente.' })
  })

  it('pedido sem corpo não envia Content-Type', async () => {
    fetchMock.mockResolvedValueOnce(json({ ok: true }))
    await api.send('DELETE', '/api/stores/s1')
    const init = fetchMock.mock.calls[0]?.[1]
    expect(init?.body).toBeUndefined()
    expect(init?.headers).toBeUndefined()
  })
})

describe('mutateWithStatus', () => {
  it('refreshed é true quando o refresh depois da gravação funcionou', async () => {
    await saveLocalSnapshot(oldSnapshot)
    fetchMock.mockResolvedValueOnce(json({ ok: true })).mockResolvedValueOnce(json(newSnapshot))
    expect(await mutateWithStatus('DELETE', '/api/stores/s1')).toEqual({ result: { ok: true }, refreshed: true })
    expect(await loadLocalSnapshot()).toEqual(newSnapshot)
  })

  it('refreshed é false quando o refresh falha, sem lançar erro', async () => {
    await saveLocalSnapshot(oldSnapshot)
    fetchMock.mockResolvedValueOnce(json({ ok: true })).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await mutateWithStatus('DELETE', '/api/stores/s1')).toEqual({ result: { ok: true }, refreshed: false })
    expect(await loadLocalSnapshot()).toEqual(oldSnapshot)
  })

  it('refreshed é false com refresh a devolver 500', async () => {
    fetchMock.mockResolvedValueOnce(json({ ok: true })).mockResolvedValueOnce(json({ error: 'x' }, 500))
    expect((await mutateWithStatus('DELETE', '/api/stores/s1')).refreshed).toBe(false)
  })
})

describe('cópia local antiga', () => {
  it('abre uma cópia sem categories, emoji nem previousPriceCents com valores por omissão', async () => {
    const old = {
      stores: [{ id: 's1', name: 'Lidl' }],
      products: [{ id: 'p1', name: 'Leite', kind: 'volume' }],
      offers: [{ id: 'o1', productId: 'p1', storeId: 's1', brand: '', packQty: 1, packUnit: 'l', priceMode: 'pack', priceCents: 79, pricePerBaseCents: 79, nutrition: null, quality: null, notes: '', updatedAt: '2026-01-01T00:00:00.000Z' }],
      choices: [],
      listItems: [],
    } as unknown as Snapshot
    await saveLocalSnapshot(old)

    const loaded = await loadLocalSnapshot()
    expect(loaded?.categories).toEqual([])
    expect(loaded?.products[0]).toMatchObject({ categoryId: null, emoji: null })
    expect(loaded?.offers[0]).toMatchObject({ previousPriceCents: null, priceChangedAt: null })
  })
})
