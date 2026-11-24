import { describe, expect, it } from 'vitest'
import { compareOffers, groupList, groupListByCategory, resolveChoice } from '../../src/shared/compare'
import type { Offer, Snapshot } from '../../src/shared/types'

function offer(overrides: Partial<Offer> & { id: string }): Offer {
  return {
    productId: 'p1',
    storeId: 's1',
    brand: 'Marca',
    packQty: 1,
    packUnit: 'kg',
    priceMode: 'pack',
    priceCents: 100,
    pricePerBaseCents: 100,
    nutrition: null,
    quality: null,
    notes: '',
    updatedAt: '2026-01-01T00:00:00.000Z',
    previousPriceCents: null,
    priceChangedAt: null,
    ...overrides,
  }
}

describe('compareOffers', () => {
  it('sorts by price per base unit ascending', () => {
    const offers = [
      offer({ id: 'a', pricePerBaseCents: 300 }),
      offer({ id: 'b', pricePerBaseCents: 100 }),
      offer({ id: 'c', pricePerBaseCents: 200 }),
    ]
    expect(compareOffers(offers).map((o) => o.id)).toEqual(['b', 'c', 'a'])
  })

  it('does not mutate the input array', () => {
    const offers = [
      offer({ id: 'a', pricePerBaseCents: 300 }),
      offer({ id: 'b', pricePerBaseCents: 100 }),
    ]
    compareOffers(offers)
    expect(offers.map((o) => o.id)).toEqual(['a', 'b'])
  })

  it('filters by brand ignoring case and surrounding spaces', () => {
    const offers = [
      offer({ id: 'a', brand: 'Milaneza', pricePerBaseCents: 200 }),
      offer({ id: 'b', brand: 'Nacional', pricePerBaseCents: 100 }),
      offer({ id: 'c', brand: 'MILANEZA', pricePerBaseCents: 150 }),
    ]
    expect(compareOffers(offers, { brand: ' milaneza ' }).map((o) => o.id)).toEqual(['c', 'a'])
  })

  it('breaks price ties by higher quality first', () => {
    const offers = [
      offer({ id: 'a', quality: 3 }),
      offer({ id: 'b', quality: 5 }),
      offer({ id: 'c', quality: null }),
    ]
    expect(compareOffers(offers).map((o) => o.id)).toEqual(['b', 'a', 'c'])
  })

  it('breaks price and quality ties by most recent update', () => {
    const offers = [
      offer({ id: 'old', quality: 4, updatedAt: '2026-01-01T00:00:00.000Z' }),
      offer({ id: 'new', quality: 4, updatedAt: '2026-03-01T00:00:00.000Z' }),
    ]
    expect(compareOffers(offers).map((o) => o.id)).toEqual(['new', 'old'])
  })
})

describe('resolveChoice', () => {
  const offers = [
    offer({ id: 'a', brand: 'X', pricePerBaseCents: 300 }),
    offer({ id: 'b', brand: 'Y', pricePerBaseCents: 100 }),
    offer({ id: 'c', brand: 'Z', pricePerBaseCents: 200 }),
  ]

  it('returns the cheapest of all brands for kind cheapest', () => {
    expect(resolveChoice({ productId: 'p1', kind: 'cheapest', offerId: null }, offers)?.id).toBe('b')
  })

  it('returns the chosen offer for kind offer', () => {
    expect(resolveChoice({ productId: 'p1', kind: 'offer', offerId: 'c' }, offers)?.id).toBe('c')
  })

  it('returns null when the chosen offer was deleted', () => {
    expect(resolveChoice({ productId: 'p1', kind: 'offer', offerId: 'gone' }, offers)).toBeNull()
  })

  it('returns null when there is no choice', () => {
    expect(resolveChoice(undefined, offers)).toBeNull()
  })

  it('returns null for cheapest when there are no offers', () => {
    expect(resolveChoice({ productId: 'p1', kind: 'cheapest', offerId: null }, [])).toBeNull()
  })
})

describe('groupList', () => {
  const snapshot: Snapshot = {
    categories: [],
    stores: [
      { id: 'sB', name: 'Pingo Doce' },
      { id: 'sA', name: 'Aldi' },
      { id: 'sC', name: 'Continente' },
    ],
    products: [
      { id: 'p1', name: 'Massa', kind: 'weight', categoryId: null, emoji: null },
      { id: 'p2', name: 'Leite', kind: 'volume', categoryId: null, emoji: null },
      { id: 'p3', name: 'Arroz', kind: 'weight', categoryId: null, emoji: null },
      { id: 'p4', name: 'Ovos', kind: 'count', categoryId: null, emoji: null },
    ],
    offers: [
      offer({ id: 'o1', productId: 'p1', storeId: 'sB', pricePerBaseCents: 200 }),
      offer({ id: 'o2', productId: 'p2', storeId: 'sA', pricePerBaseCents: 100 }),
      offer({ id: 'o3', productId: 'p3', storeId: 'sC', pricePerBaseCents: 150 }),
    ],
    choices: [
      { productId: 'p1', kind: 'offer', offerId: 'o1' },
      { productId: 'p2', kind: 'cheapest', offerId: null },
      { productId: 'p3', kind: 'offer', offerId: 'deleted' },
    ],
    listItems: [
      { id: 'i1', productId: 'p1', qty: 1, bought: false },
      { id: 'i2', productId: 'p2', qty: 2, bought: false },
      { id: 'i3', productId: 'p3', qty: 1, bought: false },
      { id: 'i4', productId: 'p4', qty: 1, bought: false },
    ],
  }

  it('puts the current store first, other stores by name, and no-store group last', () => {
    const groups = groupList(snapshot, 'sB')
    expect(groups.map((g) => g.storeId)).toEqual(['sB', 'sA', null])
    expect(groups.map((g) => g.storeName)).toEqual(['Pingo Doce', 'Aldi', 'Sem loja definida'])
  })

  it('sorts remaining stores by name when no store is current', () => {
    const extra: Snapshot = {
      ...snapshot,
      choices: [
        ...snapshot.choices.filter((c) => c.productId !== 'p3'),
        { productId: 'p3', kind: 'offer', offerId: 'o3' },
      ],
    }
    expect(groupList(extra, null).map((g) => g.storeId)).toEqual(['sA', 'sC', 'sB', null])
  })

  it('sends items with a deleted choice or without offers to the no-store group', () => {
    const last = groupList(snapshot, 'sB').at(-1)!
    expect(last.items.map((e) => e.item.id)).toEqual(['i3', 'i4'])
    expect(last.items.every((e) => e.offer === null)).toBe(true)
  })

  it('exposes item, product and resolved offer', () => {
    const first = groupList(snapshot, 'sB')[0]
    expect(first?.items).toEqual([
      { item: snapshot.listItems[0], product: snapshot.products[0], offer: snapshot.offers[0] },
    ])
  })

  it('omits the no-store group when every item has an offer', () => {
    const full: Snapshot = { ...snapshot, listItems: snapshot.listItems.slice(0, 2) }
    expect(groupList(full, null).map((g) => g.storeId)).toEqual(['sA', 'sB'])
  })

  it('returns no groups for an empty list', () => {
    expect(groupList({ ...snapshot, listItems: [] }, 'sA')).toEqual([])
  })
})

describe('groupListByCategory', () => {
  const snapshot: Snapshot = {
    categories: [
      { id: 'cB', name: 'Proteínas', emoji: null },
      { id: 'cA', name: 'Laticínios', emoji: null },
    ],
    stores: [{ id: 's1', name: 'Lidl' }],
    products: [
      { id: 'p1', name: 'Frango', kind: 'weight', categoryId: 'cB', emoji: null },
      { id: 'p2', name: 'Leite', kind: 'volume', categoryId: 'cA', emoji: null },
      { id: 'p3', name: 'Sal', kind: 'weight', categoryId: null, emoji: null },
      { id: 'p4', name: 'Pão', kind: 'weight', categoryId: 'apagada', emoji: null },
    ],
    offers: [offer({ id: 'o1', productId: 'p2', storeId: 's1', pricePerBaseCents: 100 })],
    choices: [{ productId: 'p2', kind: 'cheapest', offerId: null }],
    listItems: [
      { id: 'i1', productId: 'p1', qty: 1, bought: false },
      { id: 'i2', productId: 'p2', qty: 1, bought: false },
      { id: 'i3', productId: 'p3', qty: 1, bought: false },
      { id: 'i4', productId: 'p4', qty: 1, bought: false },
      { id: 'i5', productId: 'removido', qty: 1, bought: false },
    ],
  }

  it('agrupa por categoria por ordem alfabética e põe "Sem categoria" no fim', () => {
    const groups = groupListByCategory(snapshot, null)
    expect(groups.map((g) => g.categoryName)).toEqual(['Laticínios', 'Proteínas', 'Sem categoria'])
    expect(groups[2]?.items.map((e) => e.product.id).sort()).toEqual(['p3', 'p4'])
  })

  it('cada item mantém a oferta resolvida e ignora produtos que já não existem', () => {
    const groups = groupListByCategory(snapshot, null)
    expect(groups[0]?.items[0]?.offer?.id).toBe('o1')
    expect(groups.flatMap((g) => g.items).some((e) => e.item.id === 'i5')).toBe(false)
  })
})
