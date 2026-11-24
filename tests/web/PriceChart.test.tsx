import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Offer } from '../../src/shared/types'
import { OfferHistory } from '../../src/web/components/OfferHistory'
import { OfferRow } from '../../src/web/components/OfferRow'
import { PriceChart } from '../../src/web/components/PriceChart'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const point = (priceCents: number, recordedAt: string) => ({ priceCents, pricePerBaseCents: priceCents, recordedAt })

describe('PriceChart', () => {
  it('desenha um ponto por entrada e escreve o mínimo e o máximo', () => {
    const { container } = render(<PriceChart unitLabel="L" points={[point(95, '2026-11-01T00:00:00Z'), point(105, '2026-11-08T00:00:00Z'), point(100, '2026-11-15T00:00:00Z')]} />)
    expect(container.querySelectorAll('circle')).toHaveLength(3)
    expect(screen.getByText(/Mínimo 0,95/)).toBeTruthy()
    expect(screen.getByText(/Máximo 1,05/)).toBeTruthy()
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('0,95')
  })

  it('com um só ponto mostra "Ainda sem alterações de preço"', () => {
    render(<PriceChart points={[point(95, '2026-11-01T00:00:00Z')]} />)
    expect(screen.getByText('Ainda sem alterações de preço')).toBeTruthy()
  })
})

describe('OfferRow: variação', () => {
  const offer = (fields: Partial<Offer>): Offer => ({
    id: 'o1', productId: 'p1', storeId: 's1', brand: 'Mimosa', packQty: 1, packUnit: 'l', priceMode: 'pack', priceCents: 110, pricePerBaseCents: 110,
    nutrition: null, quality: null, notes: '', updatedAt: '2026-11-10T00:00:00.000Z', previousPriceCents: 100, priceChangedAt: '2026-11-12T10:00:00.000Z', ...fields,
  })

  it('mostra Subiu e Desceu com seta e texto, e nada quando não mudou', () => {
    const { rerender } = render(<ul><OfferRow offer={offer({})} storeName="Lidl" kind="volume" /></ul>)
    expect(screen.getByText(/Subiu 0,10/)).toBeTruthy()
    expect(screen.getByText(/desde 12\/11\/2026/)).toBeTruthy()
    rerender(<ul><OfferRow offer={offer({ priceCents: 90 })} storeName="Lidl" kind="volume" /></ul>)
    expect(screen.getByText(/Desceu 0,10/)).toBeTruthy()
    rerender(<ul><OfferRow offer={offer({ previousPriceCents: null, priceChangedAt: null })} storeName="Lidl" kind="volume" /></ul>)
    expect(screen.queryByText(/Subiu|Desceu/)).toBeNull()
  })
})

describe('OfferHistory', () => {
  it('carrega o histórico ao abrir e mostra as alterações', async () => {
    const f = vi.fn(async (_input: RequestInfo | URL) => Response.json({ points: [point(95, '2026-11-01T10:00:00Z'), point(105, '2026-11-08T10:00:00Z')] }))
    vi.stubGlobal('fetch', f)
    const { container } = render(<OfferHistory offerId="o1" unitLabel="L" />)
    const details = container.querySelector('details')!
    details.open = true
    fireEvent(details, new Event('toggle'))
    await waitFor(() => expect(container.querySelectorAll('circle')).toHaveLength(2))
    expect(String(f.mock.calls[0]?.[0])).toBe('/api/offers/o1/history')
    expect(screen.getByText('08/11/2026')).toBeTruthy()
  })

  it('sem rede mostra "O histórico de preços precisa de ligação."', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    const { container } = render(<OfferHistory offerId="o1" unitLabel="L" />)
    const details = container.querySelector('details')!
    details.open = true
    fireEvent(details, new Event('toggle'))
    expect(await screen.findByText('O histórico de preços precisa de ligação.')).toBeTruthy()
  })
})
