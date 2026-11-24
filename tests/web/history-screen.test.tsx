import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PurchaseTrip } from '../../src/shared/types'
import { HistoryScreen } from '../../src/web/screens/HistoryScreen'

const trip = (id: string, boughtAt: string, extra: Partial<PurchaseTrip> = {}): PurchaseTrip => ({
  id,
  boughtAt,
  storeNames: ['Lidl'],
  totalCents: 300,
  unpricedCount: 1,
  items: [
    { id: `${id}-1`, productId: 'p1', productName: 'Arroz', storeId: 's1', storeName: 'Lidl', qty: 2, unitPriceCents: 150 },
    { id: `${id}-2`, productId: 'p2', productName: 'Sal', storeId: null, storeName: null, qty: 1, unitPriceCents: null },
  ],
  ...extra,
})

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('HistoryScreen', () => {
  it('mostra as idas com data, lojas e total, e cada ida abre os itens', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ trips: [trip('t2', '2026-11-20T10:00:00.000Z'), trip('t1', '2026-11-10T10:00:00.000Z', { storeNames: [] })], nextBefore: null })))
    render(<HistoryScreen onSignedOut={() => {}} />)

    const heads = await screen.findAllByRole('button', { expanded: false })
    expect(heads[0]?.textContent).toContain('20/11/2026')
    expect(heads[0]?.textContent).toContain('Lidl')
    expect(heads[0]?.textContent).toContain('3,00')
    expect(heads[1]?.textContent).not.toContain('Lidl')

    fireEvent.click(heads[0]!)
    const items = within(screen.getAllByRole('list')[1]!).getAllByRole('listitem').map((li) => li.textContent)
    expect(items[0]).toContain('2 × Arroz')
    expect(items[0]).toContain('3,00')
    expect(items[1]).toContain('sem preço')
    expect(items.at(-1)).toContain('1 sem preço, não incluídos no total')
  })

  it('"Carregar mais" pede a página seguinte com before e junta sem repetir', async () => {
    const f = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('before=')
        ? json({ trips: [trip('t2', '2026-11-20T10:00:00.000Z'), trip('t1', '2026-11-10T10:00:00.000Z')], nextBefore: null })
        : json({ trips: [trip('t2', '2026-11-20T10:00:00.000Z')], nextBefore: '2026-11-20T10:00:00.000Z' }),
    )
    vi.stubGlobal('fetch', f)
    render(<HistoryScreen onSignedOut={() => {}} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Carregar mais' }))
    await waitFor(() => expect(screen.getAllByRole('button', { expanded: false })).toHaveLength(2))
    expect(String(f.mock.calls[1]?.[0])).toBe('/api/purchases?limit=20&before=2026-11-20T10%3A00%3A00.000Z')
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull()
  })

  it('sem rede mostra "O histórico precisa de ligação"', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    render(<HistoryScreen onSignedOut={() => {}} />)
    expect(await screen.findByText('O histórico precisa de ligação.')).toBeTruthy()
  })

  it('lista vazia explica como as compras entram aqui', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ trips: [], nextBefore: null })))
    render(<HistoryScreen onSignedOut={() => {}} />)
    expect(await screen.findByText('Ainda não há compras')).toBeTruthy()
    expect(screen.getByText(/Concluir compras/)).toBeTruthy()
  })

  it('401 termina a sessão', async () => {
    const out = vi.fn()
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'x' }, 401)))
    render(<HistoryScreen onSignedOut={out} />)
    await waitFor(() => expect(out).toHaveBeenCalled())
  })

  it('voltar a pôr na lista, corrigir e apagar chamam a API', async () => {
    const f = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => json({ trips: [trip('t1', '2026-11-20T10:00:00.000Z')], nextBefore: null, ok: true }))
    vi.stubGlobal('fetch', f)
    render(<HistoryScreen onSignedOut={() => {}} stores={[{ id: 's1', name: 'Lidl' }, { id: 's2', name: 'Continente' }]} />)
    fireEvent.click((await screen.findAllByRole('button', { expanded: false }))[0]!)

    fireEvent.click(screen.getByRole('button', { name: 'Voltar a pôr na lista' }))
    await waitFor(() => expect(f.mock.calls.some(([u, i]) => String(u) === '/api/purchases/trips/t1/restore' && i?.method === 'POST')).toBe(true))

    fireEvent.click(await screen.findByRole('button', { name: 'Corrigir Arroz' }))
    fireEvent.change(screen.getByLabelText('Preço pago (por embalagem)'), { target: { value: '1,20' } })
    fireEvent.change(screen.getByLabelText('Loja'), { target: { value: 's2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => {
      const call = f.mock.calls.find(([u, i]) => String(u) === '/api/purchases/items/t1-1' && i?.method === 'PATCH')
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ storeId: 's2', price: '1,20', qty: 2 })
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Apagar compra' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar apagar' }))
    await waitFor(() => expect(f.mock.calls.some(([u, i]) => String(u) === '/api/purchases/trips/t1' && i?.method === 'DELETE')).toBe(true))
  })

  it('o Resumo de gastos mostra o total por mês, categoria e loja', async () => {
    const summary = {
      months: [{ month: '2026-11', totalCents: 1250, unpricedCount: 1, tripCount: 2, byCategory: [{ name: 'Laticínios', totalCents: 1250 }], byStore: [{ name: 'Lidl', totalCents: 1250 }] }],
    }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => (String(input).includes('/summary') ? json(summary) : json({ trips: [], nextBefore: null }))))
    render(<HistoryScreen onSignedOut={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Resumo de gastos' }))
    expect(await screen.findByText('Laticínios')).toBeTruthy()
    expect(screen.getByText('Lidl')).toBeTruthy()
    expect(screen.getByText(/2 idas às compras, 1 itens sem preço/)).toBeTruthy()
  })
})
