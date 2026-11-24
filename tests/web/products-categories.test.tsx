import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Snapshot } from '../../src/shared/types'
import { AppDataProvider } from '../../src/web/appData'
import { clearLocalSnapshot } from '../../src/web/localStore'
import { ProductScreen } from '../../src/web/screens/ProductScreen'

const base: Snapshot = {
  stores: [],
  categories: [
    { id: 'c1', name: 'Laticínios', emoji: '🥛' },
    { id: 'c2', name: 'Proteínas', emoji: '🥩' },
  ],
  products: [
    { id: 'p1', name: 'Leite', kind: 'volume', categoryId: 'c1', emoji: null },
    { id: 'p2', name: 'Frango', kind: 'weight', categoryId: 'c2', emoji: '🍗' },
    { id: 'p3', name: 'Sal', kind: 'weight', categoryId: null, emoji: null },
  ],
  offers: [],
  choices: [],
  listItems: [],
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
let server: Snapshot
let aiReady = false

function mockFetch() {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const path = String(input)
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    if (method === 'GET' && path === '/api/snapshot') return json(server)
    if (method === 'GET' && path === '/api/ai') return json({ available: aiReady, hasKey: aiReady })
    if (method === 'POST' && path === '/api/ai/emoji') return json({ emoji: '🧂' })
    if (method === 'POST' && path === '/api/products') {
      const product = { id: 'new', categoryId: null, emoji: null, ...body }
      server.products = [...server.products, product]
      return json(product, 201)
    }
    if (method === 'PATCH' && path.startsWith('/api/products/')) {
      server.products = server.products.map((p) => (p.id === path.split('/')[3] ? { ...p, ...body } : p))
      return json({ ok: true })
    }
    return json({ error: `Pedido inesperado: ${method} ${path}` }, 500)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const writes = (f: ReturnType<typeof mockFetch>) =>
  f.mock.calls
    .filter(([, init]) => (init?.method ?? 'GET') !== 'GET')
    .map(([url, init]) => ({ method: init?.method, path: String(url), body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined }))

function renderScreen() {
  function Harness() {
    const [snapshot, setSnapshot] = useState(server)
    return (
      <AppDataProvider snapshot={snapshot} reload={async () => {}} onSnapshot={setSnapshot} onUnauthorized={() => {}}>
        <ProductScreen />
      </AppDataProvider>
    )
  }
  render(<Harness />)
}

const names = () => within(screen.getByRole('list')).getAllByRole('listitem').map((li) => li.textContent)

beforeEach(async () => {
  await clearLocalSnapshot()
  server = structuredClone(base)
  aiReady = false
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Produtos com categoria e emoji', () => {
  it('o ícone é o do produto, senão o da categoria, senão nada', () => {
    mockFetch()
    renderScreen()
    expect(names()).toEqual(['🍗Frango', '🥛Leite', 'Sal'])
  })

  it('o filtro mostra só os produtos da categoria, e "Sem categoria"', () => {
    mockFetch()
    renderScreen()
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'c1' } })
    expect(names()).toEqual(['🥛Leite'])
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'none' } })
    expect(names()).toEqual(['Sal'])
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'all' } })
    expect(names()).toHaveLength(3)
  })

  it('criar um produto envia categoryId e emoji', async () => {
    const f = mockFetch()
    renderScreen()
    fireEvent.click(screen.getByRole('button', { name: 'Novo produto' }))
    fireEvent.change(screen.getByLabelText('Nome do produto'), { target: { value: 'Iogurte' } })
    fireEvent.change(screen.getAllByLabelText('Categoria').find((el) => el.id === 'new-product-category')!, { target: { value: 'c1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Emoji 🧀' }))
    fireEvent.click(screen.getByRole('button', { name: 'Criar produto' }))
    await waitFor(() =>
      expect(writes(f)).toEqual([{ method: 'POST', path: '/api/products', body: { name: 'Iogurte', kind: 'weight', categoryId: 'c1', emoji: '🧀' } }]),
    )
  })

  it('editar a categoria e o emoji no detalhe envia só esses campos', async () => {
    const f = mockFetch()
    renderScreen()
    fireEvent.click(screen.getByRole('button', { name: /Sal/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Categoria e ícone' }))
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'c2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Emoji 🍯' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(writes(f)).toEqual([{ method: 'PATCH', path: '/api/products/p3', body: { categoryId: 'c2', emoji: '🍯' } }]))
  })

  it('Sugerir só aparece se a IA estiver ligada e preenche o emoji sem gravar', async () => {
    aiReady = false
    const f = mockFetch()
    renderScreen()
    fireEvent.click(screen.getByRole('button', { name: 'Novo produto' }))
    fireEvent.change(screen.getByLabelText('Nome do produto'), { target: { value: 'Sal' } })
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByRole('button', { name: 'Sugerir' })).toBeNull()
    cleanup()

    aiReady = true
    renderScreen()
    fireEvent.click(screen.getByRole('button', { name: 'Novo produto' }))
    fireEvent.change(screen.getByLabelText('Nome do produto'), { target: { value: 'Sal' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Sugerir' }))
    await waitFor(() => expect(document.querySelector('.emoji-preview')?.textContent).toBe('🧂'))
    expect(writes(f).filter((w) => w.method !== 'POST' || w.path !== '/api/ai/emoji')).toEqual([])
  })
})
