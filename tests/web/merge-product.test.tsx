import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Offer, Snapshot } from '../../src/shared/types'
import { AppDataProvider } from '../../src/web/appData'
import { clearLocalSnapshot } from '../../src/web/localStore'
import { ProductScreen } from '../../src/web/screens/ProductScreen'

const offer = (id: string, productId: string): Offer => ({
  id, productId, storeId: 's1', brand: 'M', packQty: 1, packUnit: 'l', priceMode: 'pack', priceCents: 100, pricePerBaseCents: 100,
  nutrition: null, quality: null, notes: '', updatedAt: '2026-11-01T00:00:00.000Z', previousPriceCents: null, priceChangedAt: null,
})

const base: Snapshot = {
  stores: [{ id: 's1', name: 'Lidl' }],
  categories: [],
  products: [
    { id: 'p1', name: 'Leite de soja', kind: 'volume', categoryId: null, emoji: null },
    { id: 'p2', name: 'Bebida de soja', kind: 'volume', categoryId: null, emoji: null },
    { id: 'p3', name: 'Arroz', kind: 'weight', categoryId: null, emoji: null },
  ],
  offers: [offer('o1', 'p1'), offer('o2', 'p1')],
  choices: [],
  listItems: [{ id: 'i1', productId: 'p1', qty: 1, bought: false }],
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
let server: Snapshot
let mergeResponse: Response | null

function mockFetch() {
  const f = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const path = String(input)
    if (method === 'GET' && path === '/api/snapshot') return json(server)
    if (method === 'GET' && path === '/api/ai') return json({ available: false, hasKey: false })
    if (method === 'POST' && path.endsWith('/merge')) {
      if (mergeResponse) return mergeResponse
      server.products = server.products.filter((p) => p.id !== 'p1')
      return json({ ok: true, movedOffers: 2, mergedOffers: 0, movedItems: 1 })
    }
    return json({ error: `Pedido inesperado: ${method} ${path}` }, 500)
  })
  vi.stubGlobal('fetch', f)
  return f
}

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

const openMerge = (name: RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }))
  fireEvent.click(screen.getByRole('button', { name: 'Juntar com outro produto…' }))
}

beforeEach(async () => {
  await clearLocalSnapshot()
  server = structuredClone(base)
  mergeResponse = null
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Juntar produtos', () => {
  it('lista só produtos do mesmo tipo, exclui o próprio e mostra o resumo antes de confirmar', () => {
    mockFetch()
    renderScreen()
    openMerge(/Leite de soja/)
    const options = Array.from((screen.getByLabelText(/Juntar Leite de soja com/) as HTMLSelectElement).options).map((o) => o.textContent)
    expect(options).toEqual(['Escolha um produto', 'Bebida de soja'])

    fireEvent.change(screen.getByLabelText(/Juntar Leite de soja com/), { target: { value: 'p2' } })
    expect(screen.getByText(/2 ofertas e 1 item da lista passam para Bebida de soja/)).toBeTruthy()
  })

  it('confirmar envia intoId e abre o produto de destino', async () => {
    const f = mockFetch()
    renderScreen()
    openMerge(/Leite de soja/)
    fireEvent.change(screen.getByLabelText(/Juntar Leite de soja com/), { target: { value: 'p2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar juntar' }))

    expect(await screen.findByRole('heading', { name: 'Bebida de soja' })).toBeTruthy()
    const post = f.mock.calls.find(([, init]) => init?.method === 'POST')
    expect(String(post?.[0])).toBe('/api/products/p1/merge')
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ intoId: 'p2' })
  })

  it('mostra o erro do servidor e não fecha', async () => {
    mockFetch()
    mergeResponse = json({ error: 'Só é possível juntar produtos do mesmo tipo.' }, 400)
    renderScreen()
    openMerge(/Leite de soja/)
    fireEvent.change(screen.getByLabelText(/Juntar Leite de soja com/), { target: { value: 'p2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar juntar' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Só é possível juntar produtos do mesmo tipo.')
  })

  it('sem produtos compatíveis diz que não há outro do mesmo tipo', () => {
    mockFetch()
    renderScreen()
    openMerge(/Arroz/)
    expect(screen.getByText('Não há outro produto do mesmo tipo.')).toBeTruthy()
  })

  it('ao escrever um nome repetido avisa e permite abrir o produto existente', async () => {
    mockFetch()
    renderScreen()
    fireEvent.click(screen.getByRole('button', { name: 'Novo produto' }))
    fireEvent.change(screen.getByLabelText('Nome do produto'), { target: { value: 'LEITE  de Sója' } })
    expect(screen.getByRole('status').textContent).toContain('Já existe um produto chamado Leite de soja')
    fireEvent.click(screen.getByRole('button', { name: 'Abrir o produto existente' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Leite de soja' })).toBeTruthy())
  })
})
