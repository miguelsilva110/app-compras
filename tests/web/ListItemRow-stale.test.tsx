import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Offer } from '../../src/shared/types'
import { AppDataProvider } from '../../src/web/appData'
import type { Snapshot } from '../../src/shared/types'
import { ListItemRow, type ListEntry } from '../../src/web/components/ListItemRow'

afterEach(cleanup)

const offer = (updatedAt: string): Offer => ({
  id: 'o1', productId: 'p1', storeId: 's1', brand: 'X', packQty: 1, packUnit: 'kg', priceMode: 'pack', priceCents: 100,
  pricePerBaseCents: 100, nutrition: null, quality: null, notes: '', updatedAt, previousPriceCents: null, priceChangedAt: null,
})
const entry = (o: Offer): ListEntry =>
  ({ item: { id: 'i1', productId: 'p1', qty: 1, bought: false }, product: { id: 'p1', name: 'Arroz', kind: 'weight', categoryId: null, emoji: null }, offer: o }) as ListEntry

const empty: Snapshot = { stores: [], categories: [], products: [], offers: [], choices: [], listItems: [] }
const wrap = (node: React.ReactNode) =>
  render(
    <AppDataProvider snapshot={empty} reload={async () => {}} onSnapshot={() => {}} onUnauthorized={() => {}}>
      {node}
    </AppDataProvider>,
  )

const props = { onToggle: () => {}, onQty: () => {}, onRemove: () => {}, onChooseOffer: () => {} }

describe('ListItemRow: preço desatualizado', () => {
  it('mostra o aviso e o botão Confirmar preço', () => {
    const onConfirmPrice = vi.fn()
    wrap(<ListItemRow {...props} entry={entry(offer('2020-01-01T00:00:00Z'))} onConfirmPrice={onConfirmPrice} />)
    expect(screen.getByText(/preço de há/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar preço de Arroz' }))
    expect(onConfirmPrice).toHaveBeenCalled()
  })
  it('sem aviso quando o preço é recente', () => {
    wrap(<ListItemRow {...props} entry={entry(offer(new Date().toISOString()))} onConfirmPrice={() => {}} />)
    expect(screen.queryByText(/preço de há/)).toBeNull()
  })
})
