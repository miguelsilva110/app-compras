import { describe, expect, it } from 'vitest'
import { activeDiscounts, discountScenarios } from '../../src/shared/discount'
import type { Offer, Snapshot } from '../../src/shared/types'

const now = Date.parse('2026-11-24T12:00:00Z')
const offer = (id: string, productId: string, storeId: string, priceCents: number, perBase = priceCents): Offer => ({
  id, productId, storeId, brand: id, packQty: 1, packUnit: 'kg', priceMode: 'pack', priceCents, pricePerBaseCents: perBase,
  nutrition: null, quality: null, notes: '', updatedAt: '2026-11-20T00:00:00Z', previousPriceCents: null, priceChangedAt: null,
})

const snapshot = (discount: Snapshot['stores'][number]['discount']): Snapshot => ({
  categories: [],
  stores: [{ id: 'c', name: 'Continente', ...(discount && { discount }) }, { id: 'l', name: 'Lidl' }],
  products: [
    { id: 'p1', name: 'Arroz', kind: 'weight', categoryId: null, emoji: null },
    { id: 'p2', name: 'Massa', kind: 'weight', categoryId: null, emoji: null },
    { id: 'p3', name: 'Sal', kind: 'weight', categoryId: null, emoji: null },
  ],
  offers: [offer('a', 'p1', 'c', 200), offer('b', 'p1', 'l', 150), offer('c', 'p2', 'c', 100), offer('d', 'p2', 'l', 90), offer('e', 'p3', 'l', 50)],
  choices: [
    { productId: 'p1', kind: 'cheapest', offerId: null },
    { productId: 'p2', kind: 'cheapest', offerId: null },
  ],
  listItems: [
    { id: 'i1', productId: 'p1', qty: 2, bought: false },
    { id: 'i2', productId: 'p2', qty: 1, bought: false },
    { id: 'i3', productId: 'p3', qty: 1, bought: false },
    { id: 'i4', productId: 'p1', qty: 9, bought: true },
  ],
})

describe('descontos de loja', () => {
  it('só conta descontos ativos', () => {
    expect(activeDiscounts(snapshot({ percent: 15, until: null, note: '' }), now)).toHaveLength(1)
    expect(activeDiscounts(snapshot({ percent: 15, until: '2026-11-24', note: '' }), now)).toHaveLength(1)
    expect(activeDiscounts(snapshot({ percent: 15, until: '2026-11-23', note: '' }), now)).toHaveLength(0)
    expect(activeDiscounts(snapshot(undefined), now)).toHaveLength(0)
  })

  it('compara tudo na loja com desconto contra repartir', () => {
    const [s] = discountScenarios(snapshot({ percent: 20, until: null, note: 'cartão' }), null, now)
    // Continente cobre p1 e p2 (p3 não existe lá). Tudo lá: (2*200 + 100) * 0,8 = 400. Repartido: 2*150 + 90 = 390.
    expect(s).toMatchObject({ covered: 2, missing: 1, allInStoreCents: 400, splitCents: 390, savingCents: -10 })
  })

  it('um desconto grande faz compensar tudo na mesma loja', () => {
    const [s] = discountScenarios(snapshot({ percent: 30, until: null, note: '' }), null, now)
    expect(s?.allInStoreCents).toBe(350)
    expect(s?.savingCents).toBe(40)
  })

  it('sem desconto ativo ou sem itens por comprar não há cenários', () => {
    expect(discountScenarios(snapshot(undefined), null, now)).toEqual([])
    const done = snapshot({ percent: 20, until: null, note: '' })
    done.listItems = done.listItems.map((i) => ({ ...i, bought: true }))
    expect(discountScenarios(done, null, now)).toEqual([])
  })
})
