import type { Choice, ListItem, Offer, Product, Snapshot } from './types'
import { normalizeBrand } from './units'

const NO_STORE_NAME = 'Sem loja definida'

export function compareOffers(offers: Offer[], opts?: { brand?: string }): Offer[] {
  const brand = opts?.brand === undefined ? null : normalizeBrand(opts.brand)
  return offers
    .filter((o) => brand === null || normalizeBrand(o.brand) === brand)
    .sort(
      (a, b) =>
        a.pricePerBaseCents - b.pricePerBaseCents ||
        (b.quality ?? -1) - (a.quality ?? -1) ||
        (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0),
    )
}

export function resolveChoice(choice: Choice | undefined, offers: Offer[]): Offer | null {
  if (!choice) return null
  if (choice.kind === 'offer') {
    return offers.find((o) => o.id === choice.offerId) ?? null
  }
  return compareOffers(offers)[0] ?? null
}

type GroupEntry = { item: ListItem; product: Product; offer: Offer | null }
type Group = { storeId: string | null; storeName: string; items: GroupEntry[] }

export function groupList(snapshot: Snapshot, currentStoreId: string | null): Group[] {
  const productsById = new Map(snapshot.products.map((p) => [p.id, p]))
  const choicesByProduct = new Map(snapshot.choices.map((c) => [c.productId, c]))
  const storesById = new Map(snapshot.stores.map((s) => [s.id, s]))

  const byStore = new Map<string | null, GroupEntry[]>()
  for (const item of snapshot.listItems) {
    const product = productsById.get(item.productId)
    if (!product) continue
    const productOffers = snapshot.offers.filter((o) => o.productId === item.productId)
    let offer = resolveChoice(choicesByProduct.get(item.productId), productOffers)
    if (!offer && currentStoreId !== null) {
      offer = compareOffers(productOffers.filter((o) => o.storeId === currentStoreId))[0] ?? null
    }
    const storeId = offer && storesById.has(offer.storeId) ? offer.storeId : null
    const entries = byStore.get(storeId) ?? []
    entries.push({ item, product, offer: storeId === null ? null : offer })
    byStore.set(storeId, entries)
  }

  const groups: Group[] = []
  for (const [storeId, items] of byStore) {
    if (storeId !== null) groups.push({ storeId, storeName: storesById.get(storeId)!.name, items })
  }
  groups.sort((a, b) => {
    if (a.storeId === currentStoreId) return -1
    if (b.storeId === currentStoreId) return 1
    return a.storeName.localeCompare(b.storeName, 'pt')
  })

  const unassigned = byStore.get(null)
  if (unassigned) groups.push({ storeId: null, storeName: NO_STORE_NAME, items: unassigned })
  return groups
}
