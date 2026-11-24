import { describe, expect, it } from 'vitest'
import type { Offer } from '../../src/shared/types'
import { describePriceChange } from '../../src/web/priceChange'

const offer = (fields: Partial<Offer>): Offer => ({
  id: 'o1', productId: 'p1', storeId: 's1', brand: '', packQty: 1, packUnit: 'l', priceMode: 'pack', priceCents: 110, pricePerBaseCents: 110,
  nutrition: null, quality: null, notes: '', updatedAt: '2026-11-10T00:00:00.000Z', previousPriceCents: 100, priceChangedAt: '2026-11-12T00:00:00.000Z', ...fields,
})

describe('describePriceChange', () => {
  it('subiu', () => expect(describePriceChange(offer({}))).toEqual({ direction: 'up', deltaCents: 10, since: '2026-11-12T00:00:00.000Z' }))
  it('desceu', () => expect(describePriceChange(offer({ priceCents: 90 }))).toMatchObject({ direction: 'down', deltaCents: 10 }))
  it('sem alteração devolve null', () => expect(describePriceChange(offer({ priceCents: 100 }))).toBeNull())
  it('sem histórico devolve null', () => expect(describePriceChange(offer({ previousPriceCents: null, priceChangedAt: null }))).toBeNull())
})
