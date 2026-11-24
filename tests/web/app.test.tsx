import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Snapshot } from '../../src/shared/types'
import { App } from '../../src/web/App'
import { clearLocalSnapshot, loadLocalSnapshot, saveLocalSnapshot } from '../../src/web/localStore'

const emptySnapshot: Snapshot = { stores: [], categories: [], products: [], offers: [], choices: [], listItems: [] }
const withStore: Snapshot = { ...emptySnapshot, stores: [{ id: 's1', name: 'Pingo Doce' }] }

type Handler = (method: string, path: string, body: unknown) => Response | Promise<Response>

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function mockFetch(handler: Handler) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    return handler(init?.method ?? 'GET', String(input), body)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const offline = () => {
  throw new TypeError('Failed to fetch')
}

const callsTo = (fetchMock: ReturnType<typeof mockFetch>, method: string, path: string) =>
  fetchMock.mock.calls.filter(([url, init]) => String(url) === path && (init?.method ?? 'GET') === method)

async function openSettings() {
  fireEvent.click(await screen.findByRole('button', { name: 'Definições' }))
  return screen.findByRole('heading', { name: 'Definições' })
}

beforeEach(async () => {
  await clearLocalSnapshot()
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('App: sessão', () => {
  it('sem sessão e sem cópia local mostra o login com o botão do Google', async () => {
    mockFetch(() => json({ error: 'Sessão terminada.' }, 401))

    render(<App />)

    const link = await screen.findByRole('link', { name: 'Entrar com Google' })
    expect(link.getAttribute('href')).toBe('/auth/google')
    expect(screen.queryByRole('button', { name: 'Comparar' })).toBeNull()
  })

  it('com cópia local e sem rede mostra os separadores, os dados locais e o aviso', async () => {
    await saveLocalSnapshot(withStore)
    mockFetch(offline)

    render(<App />)

    expect(await screen.findByText('Sem ligação, a mostrar dados guardados')).toBeTruthy()
    for (const name of ['Lista', 'Comparar', 'Produtos', 'Histórico', 'Definições']) {
      expect(screen.getByRole('button', { name })).toBeTruthy()
    }
    fireEvent.click(screen.getByRole('button', { name: 'Histórico' }))
    expect(await screen.findByRole('heading', { name: 'Histórico' })).toBeTruthy()
    expect(await screen.findByText('O histórico precisa de ligação.')).toBeTruthy()
    await openSettings()
    expect(screen.getByText('Pingo Doce')).toBeTruthy()
  })

  it('sem aviso quando a rede responde', async () => {
    await saveLocalSnapshot(withStore)
    mockFetch(() => json(withStore))

    render(<App />)

    await screen.findByRole('button', { name: 'Definições' })
    await waitFor(async () => expect((await loadLocalSnapshot())?.stores).toHaveLength(1))
    expect(screen.queryByText('Sem ligação, a mostrar dados guardados')).toBeNull()
  })

  it('sem cópia local e sem rede mostra mensagem e permite tentar de novo', async () => {
    let online = false
    mockFetch(() => (online ? json(withStore) : offline()))

    render(<App />)

    const retry = await screen.findByRole('button', { name: 'Tentar de novo' })
    online = true
    fireEvent.click(retry)

    expect(await screen.findByRole('button', { name: 'Lista' })).toBeTruthy()
  })

  it('UnauthorizedError no refresh apaga a cópia local e mostra o login', async () => {
    await saveLocalSnapshot(withStore)
    mockFetch(() => json({ error: 'Sessão terminada.' }, 401))

    render(<App />)

    expect(await screen.findByRole('link', { name: 'Entrar com Google' })).toBeTruthy()
    expect(await loadLocalSnapshot()).toBeNull()
  })

  it('volta a atualizar quando a janela recupera o foco e deteta sessão perdida', async () => {
    await saveLocalSnapshot(withStore)
    let loggedIn = true
    const fresh: Snapshot = { ...withStore, stores: [...withStore.stores, { id: 's2', name: 'Continente' }] }
    mockFetch(() => (loggedIn ? json(fresh) : json({ error: 'x' }, 401)))

    render(<App />)
    await screen.findByRole('button', { name: 'Lista' })
    await screen.findByRole('option', { name: 'Continente' })

    loggedIn = false
    fireEvent(window, new Event('focus'))

    expect(await screen.findByRole('link', { name: 'Entrar com Google' })).toBeTruthy()
  })

  it('um foco durante um refresh em curso agenda exatamente mais um refresh', async () => {
    await saveLocalSnapshot(withStore)
    let releaseFirst: (response: Response) => void = () => {}
    let calls = 0
    const fetchMock = mockFetch(() => {
      calls += 1
      if (calls === 1) return new Promise<Response>((resolve) => (releaseFirst = resolve))
      return json({ error: 'x' }, 401)
    })

    render(<App />)
    await screen.findByRole('button', { name: 'Lista' })
    await waitFor(() => expect(callsTo(fetchMock, 'GET', '/api/snapshot')).toHaveLength(1))
    await act(async () => {})

    fireEvent(window, new Event('focus'))
    fireEvent(window, new Event('focus'))
    releaseFirst(json(withStore))

    expect(await screen.findByRole('link', { name: 'Entrar com Google' })).toBeTruthy()
    expect(callsTo(fetchMock, 'GET', '/api/snapshot')).toHaveLength(2)
  })

  describe('depois de uma gravação', () => {
    const lidl = { id: 's2', name: 'Lidl' }
    const withLidl: Snapshot = { ...withStore, stores: [...withStore.stores, lidl] }
    const banner = 'Sem ligação, a mostrar dados guardados'

    async function addLidl() {
      await openSettings()
      fireEvent.change(screen.getByLabelText('Nome da loja'), { target: { value: 'Lidl' } })
      fireEvent.click(screen.getByRole('button', { name: 'Adicionar loja' }))
    }

    it('com o aviso "Sem ligação" visível, uma gravação bem sucedida e atualizada tira o aviso', async () => {
      await saveLocalSnapshot(withStore)
      let snapshotOnline = false
      mockFetch((method, path) => {
        if (method === 'POST' && path === '/api/stores') {
          snapshotOnline = true
          return json(lidl, 201)
        }
        if (path === '/api/snapshot') return snapshotOnline ? json(withLidl) : offline()
        return json({ error: 'não encontrado' }, 404)
      })

      render(<App />)
      expect(await screen.findByText(banner)).toBeTruthy()
      await addLidl()

      expect(await screen.findByText('Lidl')).toBeTruthy()
      await waitFor(() => expect(screen.queryByText(banner)).toBeNull())
    })

    it('se a gravação passou mas o refresh falhou, pede um reload e o item aparece quando funciona', async () => {
      await saveLocalSnapshot(withStore)
      let snapshotCalls = 0
      let written = false
      const fetchMock = mockFetch((method, path) => {
        if (method === 'POST' && path === '/api/stores') {
          written = true
          return json(lidl, 201)
        }
        if (path === '/api/snapshot') {
          snapshotCalls += 1
          if (!written) return json(withStore)
          return snapshotCalls === 2 ? offline() : json(withLidl)
        }
        return json({ error: 'não encontrado' }, 404)
      })

      render(<App />)
      await screen.findByRole('button', { name: 'Definições' })
      await waitFor(() => expect(callsTo(fetchMock, 'GET', '/api/snapshot')).toHaveLength(1))
      await addLidl()

      expect(await screen.findByText('Lidl')).toBeTruthy()
      expect(callsTo(fetchMock, 'GET', '/api/snapshot')).toHaveLength(3)
      expect(screen.queryByText(banner)).toBeNull()
    })

    it('se o refresh e o reload falham, mantém o aviso "Sem ligação"', async () => {
      await saveLocalSnapshot(withStore)
      let written = false
      const fetchMock = mockFetch((method, path) => {
        if (method === 'POST' && path === '/api/stores') {
          written = true
          return json(lidl, 201)
        }
        if (path === '/api/snapshot') return written ? offline() : json(withStore)
        return json({ error: 'não encontrado' }, 404)
      })

      render(<App />)
      await screen.findByRole('button', { name: 'Definições' })
      await waitFor(() => expect(callsTo(fetchMock, 'GET', '/api/snapshot')).toHaveLength(1))
      await addLidl()

      expect(await screen.findByText(banner)).toBeTruthy()
      expect(callsTo(fetchMock, 'GET', '/api/snapshot')).toHaveLength(3)
    })
  })

  it('repõe a loja atual quando já não existe', async () => {
    localStorage.setItem('app-compras.currentStoreId', 'apagada')
    await saveLocalSnapshot(withStore)
    mockFetch(() => json(withStore))

    render(<App />)

    await screen.findByRole('button', { name: 'Lista' })
    await waitFor(() => expect(localStorage.getItem('app-compras.currentStoreId')).toBeNull())
  })

  it('mantém a loja atual quando existe', async () => {
    localStorage.setItem('app-compras.currentStoreId', 's1')
    await saveLocalSnapshot(withStore)
    mockFetch(() => json(withStore))

    render(<App />)

    await screen.findByRole('button', { name: 'Lista' })
    expect(localStorage.getItem('app-compras.currentStoreId')).toBe('s1')
  })
})

describe('App: definições', () => {
  const me = { id: 'u1', email: 'ana@example.com', name: 'Ana' }

  function serverWith(initial: Snapshot) {
    let current = initial
    const fetchMock = mockFetch((method, path, body) => {
      if (path === '/api/me') return json(me)
      if (path === '/api/snapshot') return json(current)
      if (method === 'POST' && path === '/api/stores') {
        const store = { id: 's2', name: (body as { name: string }).name }
        current = { ...current, stores: [...current.stores, store] }
        return json(store, 201)
      }
      if (method === 'PATCH' && path.startsWith('/api/stores/')) {
        const id = path.split('/').pop()
        const name = (body as { name: string }).name
        current = { ...current, stores: current.stores.map((s) => (s.id === id ? { ...s, name } : s)) }
        return json({ id, name })
      }
      if (method === 'DELETE' && path.startsWith('/api/stores/')) {
        const id = path.split('/').pop()
        current = { ...current, stores: current.stores.filter((s) => s.id !== id) }
        return json({ ok: true })
      }
      if (method === 'POST' && path === '/auth/logout') return json({ ok: true })
      return json({ error: 'não encontrado' }, 404)
    })
    return fetchMock
  }

  it('mostra o email da sessão', async () => {
    await saveLocalSnapshot(withStore)
    serverWith(withStore)

    render(<App />)
    await openSettings()

    expect(await screen.findByText('ana@example.com')).toBeTruthy()
  })

  it('criar uma loja chama POST /api/stores e atualiza a lista', async () => {
    await saveLocalSnapshot(withStore)
    const fetchMock = serverWith(withStore)

    render(<App />)
    await openSettings()
    fireEvent.change(screen.getByLabelText('Nome da loja'), { target: { value: 'Lidl' } })
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar loja' }))

    expect(await screen.findByText('Lidl')).toBeTruthy()
    const [call] = callsTo(fetchMock, 'POST', '/api/stores')
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ name: 'Lidl' })
    expect((screen.getByLabelText('Nome da loja') as HTMLInputElement).value).toBe('')
  })

  it('renomear uma loja chama PATCH', async () => {
    await saveLocalSnapshot(withStore)
    const fetchMock = serverWith(withStore)

    render(<App />)
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Renomear Pingo Doce' }))
    fireEvent.change(screen.getByLabelText('Novo nome de Pingo Doce'), { target: { value: 'Continente' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    expect(await screen.findByText('Continente')).toBeTruthy()
    const [call] = callsTo(fetchMock, 'PATCH', '/api/stores/s1')
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ name: 'Continente' })
  })

  it('apagar pede confirmação, avisa das ofertas e só depois chama DELETE', async () => {
    await saveLocalSnapshot(withStore)
    const fetchMock = serverWith(withStore)

    render(<App />)
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Apagar Pingo Doce' }))

    expect(screen.getByText(/remove também as ofertas desta loja/)).toBeTruthy()
    expect(callsTo(fetchMock, 'DELETE', '/api/stores/s1')).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar apagar' }))

    await waitFor(() => expect(screen.queryByText('Pingo Doce')).toBeNull())
    expect(callsTo(fetchMock, 'DELETE', '/api/stores/s1')).toHaveLength(1)
  })

  it('cancelar a confirmação não apaga nada', async () => {
    await saveLocalSnapshot(withStore)
    const fetchMock = serverWith(withStore)

    render(<App />)
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Apagar Pingo Doce' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))

    expect(screen.getByText('Pingo Doce')).toBeTruthy()
    expect(callsTo(fetchMock, 'DELETE', '/api/stores/s1')).toHaveLength(0)
  })

  it('mostra o erro quando a gravação falha sem ligação', async () => {
    await saveLocalSnapshot(withStore)
    let online = true
    mockFetch((method, path) => {
      if (!online) return offline()
      if (path === '/api/me') return json(me)
      if (path === '/api/snapshot') return json(withStore)
      return json({ error: 'não encontrado' }, 404)
    })

    render(<App />)
    await openSettings()
    online = false
    fireEvent.change(screen.getByLabelText('Nome da loja'), { target: { value: 'Lidl' } })
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar loja' }))

    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText(/Sem ligação/)).toBeTruthy()
  })

  it('401 numa gravação mostra o login', async () => {
    await saveLocalSnapshot(withStore)
    mockFetch((method, path) => {
      if (path === '/api/me') return json(me)
      if (path === '/api/snapshot') return json(withStore)
      if (path === '/api/group') return json({ role: 'owner', me: 'u1', members: [], invites: [] })
      if (path === '/api/ai') return json({ available: false, provider: null, model: null, hasKey: false, defaults: { gemini: 'g', anthropic: 'a', openai: 'o' } })
      return json({ error: 'x' }, 401)
    })

    render(<App />)
    await openSettings()
    fireEvent.change(screen.getByLabelText('Nome da loja'), { target: { value: 'Lidl' } })
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar loja' }))

    expect(await screen.findByRole('link', { name: 'Entrar com Google' })).toBeTruthy()
    expect(await loadLocalSnapshot()).toBeNull()
  })

  it('sair chama POST /auth/logout, apaga a cópia local e mostra o login', async () => {
    await saveLocalSnapshot(withStore)
    localStorage.setItem('app-compras.currentStoreId', 's1')
    const fetchMock = serverWith(withStore)

    render(<App />)
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }))

    expect(await screen.findByRole('link', { name: 'Entrar com Google' })).toBeTruthy()
    expect(callsTo(fetchMock, 'POST', '/auth/logout')).toHaveLength(1)
    expect(await loadLocalSnapshot()).toBeNull()
    expect(localStorage.getItem('app-compras.currentStoreId')).toBeNull()
  })

  it('um refresh ainda em curso quando o utilizador sai não repõe os dados nem o ecrã', async () => {
    await saveLocalSnapshot(withStore)
    let releaseSnapshot: (response: Response) => void = () => {}
    const heldSnapshot = new Promise<Response>((resolve) => {
      releaseSnapshot = resolve
    })
    const fetchMock = mockFetch((method, path) => {
      if (path === '/api/me') return json(me)
      if (path === '/api/snapshot') return heldSnapshot
      if (method === 'POST' && path === '/auth/logout') return json({ ok: true })
      return json({ error: 'não encontrado' }, 404)
    })

    render(<App />)
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }))
    expect(await screen.findByRole('link', { name: 'Entrar com Google' })).toBeTruthy()

    releaseSnapshot(json(withStore))
    await waitFor(() => expect(callsTo(fetchMock, 'GET', '/api/snapshot')).toHaveLength(1))
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(screen.getByRole('link', { name: 'Entrar com Google' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Comparar' })).toBeNull()
    expect(await loadLocalSnapshot()).toBeNull()
  })

  it('sair sem ligação mantém a sessão e mostra o erro', async () => {
    await saveLocalSnapshot(withStore)
    let online = true
    mockFetch((method, path) => {
      if (!online) return offline()
      if (path === '/api/me') return json(me)
      if (path === '/api/group') return json({ role: 'owner', me: 'u1', members: [], invites: [] })
      return json(withStore)
    })

    render(<App />)
    await openSettings()
    online = false
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }))

    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(await loadLocalSnapshot()).not.toBeNull()
  })
})

describe('App: lista', () => {
  const withListItem: Snapshot = {
    ...emptySnapshot,
    products: [{ id: 'p3', name: 'Ovos', kind: 'count', categoryId: null, emoji: null }],
    listItems: [{ id: 'i3', productId: 'p3', qty: 1, bought: false }],
  }

  it('"Escolher oferta" abre o detalhe do produto no separador Produtos', async () => {
    mockFetch(() => json(withListItem))

    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /^Escolher oferta/ }))

    expect(await screen.findByRole('heading', { name: 'Ovos' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Produtos' }).getAttribute('aria-current')).toBe('page')
  })

  it('voltar ao separador Produtos mostra a pesquisa e não o produto aberto antes', async () => {
    mockFetch(() => json(withListItem))

    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /^Escolher oferta/ }))
    await screen.findByRole('heading', { name: 'Ovos' })
    fireEvent.click(screen.getByRole('button', { name: 'Lista' }))
    fireEvent.click(screen.getByRole('button', { name: 'Produtos' }))

    expect(screen.getByLabelText('Pesquisar produto')).toBeTruthy()
  })
})
