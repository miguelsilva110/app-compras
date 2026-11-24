import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Snapshot } from '../../src/shared/types'
import { AppDataProvider } from '../../src/web/appData'
import { SuggestionsPanel } from '../../src/web/components/SuggestionsPanel'
import { clearLocalSnapshot } from '../../src/web/localStore'

const empty: Snapshot = { stores: [], categories: [], products: [], offers: [], choices: [], listItems: [] }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const suggestion = (productId: string, productName: string, qty: number, intervalDays: number, lastDaysAgo: number) => ({
  productId, productName, qty, typicalQty: qty, intervalDays, lastDaysAgo, daysUntilDue: intervalDays - lastDaysAgo, purchases: 3,
})

let aiReady: boolean
let respond: ((method: string, path: string) => Response | undefined) | null

function mockFetch() {
  const f = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const path = String(input)
    if (method === 'GET' && path === '/api/snapshot') return json(empty)
    if (method === 'GET' && path === '/api/ai') return json({ available: aiReady, hasKey: aiReady })
    const custom = respond?.(method, path)
    if (custom) return custom
    if (method === 'GET' && path.startsWith('/api/suggestions')) {
      return json({ days: 7, suggestions: [suggestion('p1', 'Leite', 3, 5, 4), suggestion('p2', 'Arroz', 1, 1, 0)] })
    }
    if (method === 'POST' && path === '/api/suggestions/review') {
      return json({ days: 7, items: [{ productId: 'p1', productName: 'Leite', qty: 4, reason: 'família grande' }, { productId: 'p3', productName: 'Sal', qty: 1, reason: null }], removed: ['p2'] })
    }
    return json({ id: 'x', productId: 'p', qty: 1, bought: false }, 201)
  })
  vi.stubGlobal('fetch', f)
  return f
}

const writes = (f: ReturnType<typeof mockFetch>) =>
  f.mock.calls
    .filter(([, init]) => (init?.method ?? 'GET') !== 'GET')
    .map(([url, init]) => ({ method: init?.method, path: String(url), body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined }))

const renderIt = (onSignedOut = () => {}) =>
  render(
    <AppDataProvider snapshot={empty} reload={async () => {}} onSnapshot={() => {}} onUnauthorized={() => {}}>
      <SuggestionsPanel onClose={() => {}} onSignedOut={onSignedOut} />
    </AppDataProvider>,
  )

const ask = () => fireEvent.click(screen.getByRole('button', { name: 'Ver sugestões' }))

beforeEach(async () => {
  await clearLocalSnapshot()
  aiReady = false
  respond = null
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('SuggestionsPanel', () => {
  it('pede as sugestões para N dias e mostra o motivo de cada uma', async () => {
    const f = mockFetch()
    renderIt()
    fireEvent.change(screen.getByLabelText('Número de dias'), { target: { value: '10' } })
    ask()
    expect(await screen.findByText(/compras de 5 em 5 dias, última há 4 dias/)).toBeTruthy()
    expect(screen.getByText(/compras de 1 em 1 dia, última há 0 dias/)).toBeTruthy()
    expect(f.mock.calls.some(([url]) => String(url) === '/api/suggestions?days=10')).toBe(true)
  })

  it('dias inválidos desativam o botão e mostram o erro', () => {
    mockFetch()
    renderIt()
    fireEvent.change(screen.getByLabelText('Número de dias'), { target: { value: '0' } })
    expect((screen.getByRole('button', { name: 'Ver sugestões' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Indique entre 1 e 60 dias.')).toBeTruthy()
  })

  it('adiciona à lista só as marcadas, com a quantidade ajustada', async () => {
    const f = mockFetch()
    renderIt()
    ask()
    await screen.findByText('Leite')
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar quantidade de Leite' }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Arroz/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar à lista (1)' }))

    await waitFor(() => expect(writes(f)).toEqual([{ method: 'POST', path: '/api/list', body: { productId: 'p1', qty: 4 } }]))
    expect(await screen.findByText('1 produto adicionado à lista.')).toBeTruthy()
  })

  it('sem sugestões explica porquê', async () => {
    mockFetch()
    respond = (method, path) => (path.startsWith('/api/suggestions') ? json({ days: 7, suggestions: [] }) : undefined)
    renderIt()
    ask()
    expect(await screen.findByText(/pelo menos 2 compras/)).toBeTruthy()
  })

  it('sem rede mostra "As sugestões precisam de ligação."', async () => {
    mockFetch()
    respond = (method, path) => {
      if (path.startsWith('/api/suggestions')) throw new TypeError('Failed to fetch')
      return undefined
    }
    renderIt()
    ask()
    expect((await screen.findByRole('alert')).textContent).toBe('As sugestões precisam de ligação.')
  })

  it('a revisão pela IA só aparece com IA ligada, avisa do envio e substitui a lista', async () => {
    aiReady = false
    mockFetch()
    const first = renderIt()
    ask()
    await screen.findByText('Leite')
    expect(screen.queryByRole('button', { name: 'Pedir à IA para rever' })).toBeNull()
    first.unmount()

    aiReady = true
    mockFetch()
    renderIt()
    ask()
    fireEvent.click(await screen.findByRole('button', { name: 'Pedir à IA para rever' }))
    expect(await screen.findByText(/IA: família grande/)).toBeTruthy()
    expect(screen.getByText('Sal')).toBeTruthy()
    expect(screen.queryByText('Arroz')).toBeNull()
    expect(screen.getByText('A IA retirou 1 sugestão.')).toBeTruthy()
    expect(screen.getByText(/envia ao fornecedor de IA os nomes dos produtos/i)).toBeTruthy()
  })

  it('401 termina a sessão', async () => {
    mockFetch()
    respond = (method, path) => (path.startsWith('/api/suggestions') ? json({ error: 'x' }, 401) : undefined)
    const out = vi.fn()
    renderIt(out)
    ask()
    await waitFor(() => expect(out).toHaveBeenCalled())
  })
})
