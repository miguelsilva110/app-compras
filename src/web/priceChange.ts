import type { Offer } from '../shared/types'

export type PriceChange = { direction: 'up' | 'down'; deltaCents: number; since: string }

export function describePriceChange(offer: Offer): PriceChange | null {
  if (offer.previousPriceCents === null || offer.priceChangedAt === null) return null
  const delta = offer.priceCents - offer.previousPriceCents
  if (delta === 0) return null
  return { direction: delta > 0 ? 'up' : 'down', deltaCents: Math.abs(delta), since: offer.priceChangedAt }
}
