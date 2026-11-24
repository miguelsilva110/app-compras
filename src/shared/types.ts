export type Unit = 'g' | 'kg' | 'ml' | 'l' | 'un'
export type UnitKind = 'weight' | 'volume' | 'count'

export type Nutrition = {
  energyKcal?: number
  fat?: number
  saturates?: number
  carbs?: number
  sugars?: number
  fibre?: number
  protein?: number
  salt?: number
}

export type StoreDiscount = { percent: number; until: string | null; note: string }

export type Store = { id: string; name: string; discount?: StoreDiscount }

export type Category = { id: string; name: string; emoji: string | null }

export type Product = {
  id: string
  name: string
  kind: UnitKind
  categoryId: string | null
  emoji: string | null
  photoVersion?: string | null
}

export type Offer = {
  id: string
  productId: string
  storeId: string
  brand: string
  packQty: number | null
  packUnit: Unit | null
  priceMode: 'pack' | 'per_base'
  priceCents: number
  pricePerBaseCents: number
  nutrition: Nutrition | null
  quality: number | null
  notes: string
  updatedAt: string
  previousPriceCents: number | null
  priceChangedAt: string | null
}

export type PricePoint = { priceCents: number; pricePerBaseCents: number; recordedAt: string }

export type Choice = {
  productId: string
  kind: 'offer' | 'cheapest'
  offerId: string | null
}

export type ListItem = { id: string; productId: string; qty: number; bought: boolean }

export type Snapshot = {
  stores: Store[]
  categories: Category[]
  products: Product[]
  offers: Offer[]
  choices: Choice[]
  listItems: ListItem[]
}

export type PurchaseItem = {
  id: string
  productId: string | null
  productName: string
  storeId: string | null
  storeName: string | null
  qty: number
  unitPriceCents: number | null
}

export type PurchaseTrip = {
  id: string
  boughtAt: string
  storeNames: string[]
  totalCents: number
  unpricedCount: number
  items: PurchaseItem[]
}

export type SpendLine = { name: string; totalCents: number }

export type MonthSummary = {
  month: string
  totalCents: number
  unpricedCount: number
  tripCount: number
  byCategory: SpendLine[]
  byStore: SpendLine[]
}
