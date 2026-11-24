import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Offer, Snapshot } from '../../src/shared/types'
import { AppDataProvider, CURRENT_STORE_KEY } from '../../src/web/appData'
import { ListScreen } from '../../src/web/screens/ListScreen'
import { ProductScreen } from '../../src/web/screens/ProductScreen'
import { storeColor } from '../../src/web/storeColor'

const offer = (fields: Partial<Offer> & Pick<Offer, 'id' | 'productId' | 'storeId'>): Offer => ({
  brand: '',
  packQty: 1,
  packUnit: 'kg',
  priceMode: 'pack',
  priceCents: 100,
  pricePerBaseCents: 100,
  nutrition: null,
  quality: null,
  notes: '',
  updatedAt: '2026-11-01T10:00:00.000Z',
  previousPriceCents: null,
  priceChangedAt: null,
  ...fields,
})

const snapshot: Snapshot = {
  categories: [],
  stores: [
    { id: 's1', name: 'Pingo Doce' },
    { id: 's2', name: 'Lidl' },
  ],
  products: [
    { id: 'p1', name: 'Arroz', kind: 'weight', categoryId: null, emoji: null },
    { id: 'p2', name: 'Leite', kind: 'volume', categoryId: null, emoji: null },
    { id: 'p3', name: 'Ovos', kind: 'count', categoryId: null, emoji: null },
  ],
  offers: [
    offer({ id: 'o1', productId: 'p1', storeId: 's1', brand: 'Cigala', priceCents: 129, pricePerBaseCents: 129 }),
    offer({ id: 'o2', productId: 'p1', storeId: 's2', brand: 'Bom Dia', priceCents: 99, pricePerBaseCents: 99 }),
    offer({ id: 'o3', productId: 'p2', storeId: 's2', brand: 'Mimosa', packUnit: 'l', priceCents: 79, pricePerBaseCents: 79 }),
  ],
  choices: [
    { productId: 'p1', kind: 'offer', offerId: 'o1' },
    { productId: 'p2', kind: 'cheapest', offerId: null },
  ],
  listItems: [
    { id: 'i1', productId: 'p1', qty: 2, bought: false },
    { id: 'i2', productId: 'p2', qty: 1, bought: false },
    { id: 'i3', productId: 'p3', qty: 1, bought: false },
  ],
}

function renderWith(ui: React.ReactNode, data: Snapshot = snapshot) {
  render(
    <AppDataProvider snapshot={data} reload={async () => {}} onSnapshot={() => {}} onUnauthorized={() => {}}>
      {ui}
    </AppDataProvider>,
  )
}

const group = (name: string) => screen.getByRole('region', { name }) as HTMLElement

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem(CURRENT_STORE_KEY, 's1')
})

afterEach(() => {
  cleanup()
})

describe('Lista: fita da cor da loja', () => {
  it('cada grupo com loja define --store a partir do id da loja', () => {
    renderWith(<ListScreen onOpenProduct={() => {}} />)

    expect(group('Pingo Doce (aqui)').style.getPropertyValue('--store')).toBe(`var(--store-${storeColor('s1').index})`)
    expect(group('Lidl').style.getPropertyValue('--store')).toBe(`var(--store-${storeColor('s2').index})`)
  })

  it('o grupo "Sem loja definida" não define --store (fita neutra)', () => {
    renderWith(<ListScreen onOpenProduct={() => {}} />)

    expect(group('Sem loja definida').style.getPropertyValue('--store')).toBe('')
  })

  it('só o grupo da loja atual tem o cabeçalho fixo', () => {
    renderWith(<ListScreen onOpenProduct={() => {}} />)

    expect(group('Pingo Doce (aqui)').classList.contains('here')).toBe(true)
    expect(group('Lidl').classList.contains('here')).toBe(false)
    expect(group('Sem loja definida').classList.contains('here')).toBe(false)
  })

  it('sem loja atual nenhum grupo tem cabeçalho fixo', () => {
    localStorage.clear()
    renderWith(<ListScreen onOpenProduct={() => {}} />)

    expect(document.querySelector('.list-group.here')).toBeNull()
  })

  it('o aviso "Escolher oferta" é um botão principal', () => {
    renderWith(<ListScreen onOpenProduct={() => {}} />)

    const button = within(group('Sem loja definida')).getByRole('button', { name: /^Escolher oferta/ })
    expect(button.classList.contains('primary')).toBe(true)
  })
})

describe('Lista: total estimado', () => {
  it('mostra o valor em .num e mantém o texto completo acessível', () => {
    renderWith(<ListScreen onOpenProduct={() => {}} />, { ...snapshot, listItems: snapshot.listItems.filter((item) => item.id === 'i1') })

    const footer = document.querySelector('.list-footer') as HTMLElement
    expect(within(footer).getByText('Total estimado: 2,58 €')).toBeTruthy()
    expect(footer.querySelector('.num')?.textContent).toBe('2,58 €')
  })
})

describe('Produtos: ofertas com a fita da loja', () => {
  it('cada oferta no detalhe tem a fita da sua loja e nenhuma barra de preço', () => {
    renderWith(<ProductScreen initialProductId="p1" />)

    const rows = screen.getAllByRole('listitem').filter((li) => li.classList.contains('offer'))
    expect(rows).toHaveLength(2)
    const byStore = (name: string) => rows.find((row) => within(row).queryByText(name)) as HTMLElement
    expect(byStore('Pingo Doce').style.getPropertyValue('--store')).toBe(`var(--store-${storeColor('s1').index})`)
    expect(byStore('Lidl').style.getPropertyValue('--store')).toBe(`var(--store-${storeColor('s2').index})`)
    expect(byStore('Lidl').classList.contains('striped')).toBe(true)
    expect(document.querySelector('.price-bar')).toBeNull()
  })
})
