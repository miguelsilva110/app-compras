import { groupList } from './compare'
import type { Offer, Snapshot, Store } from './types'

export type ActiveDiscount = { store: Store; percent: number; until: string | null; note: string }

const todayKey = (now: number) => new Date(now).toISOString().slice(0, 10)

export function activeDiscounts(snapshot: Snapshot, now: number = Date.now()): ActiveDiscount[] {
  const today = todayKey(now)
  return snapshot.stores.flatMap((store) => {
    const d = store.discount
    if (!d || d.percent <= 0) return []
    if (d.until !== null && d.until < today) return []
    return [{ store, percent: d.percent, until: d.until, note: d.note }]
  })
}

export type Scenario = {
  store: Store
  percent: number
  until: string | null
  note: string
  covered: number
  missing: number
  allInStoreCents: number
  splitCents: number
  savingCents: number
}

const cheapestPackOffer = (offers: Offer[], storeId: string, productId: string): Offer | undefined =>
  offers
    .filter((o) => o.productId === productId && o.storeId === storeId && o.priceMode === 'pack')
    .sort((a, b) => a.pricePerBaseCents - b.pricePerBaseCents)[0]

// Compara, para cada loja com desconto ativo, comprar tudo nela com o desconto contra comprar cada item
// onde a escolha o manda (preço normal). Só entram itens por comprar, com preço de embalagem nos dois casos.
export function discountScenarios(snapshot: Snapshot, currentStoreId: string | null, now: number = Date.now()): Scenario[] {
  const discounts = activeDiscounts(snapshot, now)
  if (discounts.length === 0) return []
  const entries = groupList(snapshot, currentStoreId)
    .flatMap((group) => group.items)
    .filter(({ item }) => !item.bought)
  if (entries.length === 0) return []

  return discounts.map(({ store, percent, until, note }) => {
    let covered = 0
    let missing = 0
    let allIn = 0
    let split = 0
    for (const { item, product, offer } of entries) {
      const here = cheapestPackOffer(snapshot.offers, store.id, product.id)
      if (!here) {
        missing += 1
        continue
      }
      const chosen = offer && offer.priceMode === 'pack' ? offer : here
      covered += 1
      allIn += here.priceCents * item.qty
      split += chosen.priceCents * item.qty
    }
    const allInStoreCents = Math.round(allIn * (1 - percent / 100))
    return { store, percent, until, note, covered, missing, allInStoreCents, splitCents: split, savingCents: split - allInStoreCents }
  })
}
