import type { MonthSummary, SpendLine } from './types'

export const NO_CATEGORY_LABEL = 'Sem categoria'
export const NO_STORE_LABEL = 'Sem loja'

export type SummaryRow = {
  tripId: string
  boughtAt: string
  qty: number
  unitPriceCents: number | null
  storeName: string | null
  categoryName: string | null
}

const monthFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit' })

export function monthKey(iso: string): string {
  const parts = monthFormat.formatToParts(new Date(iso))
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}`
}

function sorted(map: Map<string, number>): SpendLine[] {
  return [...map.entries()]
    .map(([name, totalCents]) => ({ name, totalCents }))
    .sort((a, b) => b.totalCents - a.totalCents || a.name.localeCompare(b.name, 'pt'))
}

export function summarizeSpending(rows: SummaryRow[]): MonthSummary[] {
  const months = new Map<string, { total: number; unpriced: number; trips: Set<string>; cat: Map<string, number>; store: Map<string, number> }>()
  for (const row of rows) {
    const key = monthKey(row.boughtAt)
    let m = months.get(key)
    if (!m) {
      m = { total: 0, unpriced: 0, trips: new Set(), cat: new Map(), store: new Map() }
      months.set(key, m)
    }
    m.trips.add(row.tripId)
    if (row.unitPriceCents === null) {
      m.unpriced += 1
      continue
    }
    const cents = Math.round(row.qty * row.unitPriceCents)
    m.total += cents
    const cat = row.categoryName ?? NO_CATEGORY_LABEL
    const store = row.storeName ?? NO_STORE_LABEL
    m.cat.set(cat, (m.cat.get(cat) ?? 0) + cents)
    m.store.set(store, (m.store.get(store) ?? 0) + cents)
  }
  return [...months.entries()]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([month, m]) => ({
      month,
      totalCents: m.total,
      unpricedCount: m.unpriced,
      tripCount: m.trips.size,
      byCategory: sorted(m.cat),
      byStore: sorted(m.store),
    }))
}
