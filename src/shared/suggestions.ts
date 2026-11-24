export type PurchaseRow = { productId: string; tripId: string; qty: number; boughtAt: string }

export type Suggestion = {
  productId: string
  productName: string
  qty: number
  typicalQty: number
  intervalDays: number
  lastDaysAgo: number
  daysUntilDue: number
  purchases: number
}

export type ReviewedItem = { productId: string; productName: string; qty: number; reason: string | null }

const DAY = 86_400_000

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  if (sorted.length === 0) return 0
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

export type ProductStats = { productId: string; dates: number[]; qtys: number[] }

// Uma linha por produto e ida às compras: quantidades somadas, data da ida.
export function statsByProduct(rows: PurchaseRow[]): Map<string, ProductStats> {
  const perTrip = new Map<string, { productId: string; qty: number; at: number }>()
  for (const row of rows) {
    const at = Date.parse(row.boughtAt)
    if (!Number.isFinite(at)) continue
    const key = `${row.productId}|${row.tripId}`
    const current = perTrip.get(key)
    perTrip.set(key, { productId: row.productId, qty: (current?.qty ?? 0) + row.qty, at: Math.max(current?.at ?? 0, at) })
  }
  const stats = new Map<string, ProductStats>()
  for (const entry of [...perTrip.values()].sort((a, b) => a.at - b.at)) {
    const item = stats.get(entry.productId) ?? { productId: entry.productId, dates: [], qtys: [] }
    item.dates.push(entry.at)
    item.qtys.push(entry.qty)
    stats.set(entry.productId, item)
  }
  return stats
}

export function suggestList(
  rows: PurchaseRow[],
  names: ReadonlyMap<string, string>,
  onList: ReadonlySet<string>,
  days: number,
  now: Date,
): Suggestion[] {
  if (!Number.isFinite(days) || days < 1) return []
  const result: Suggestion[] = []
  for (const stat of statsByProduct(rows).values()) {
    const name = names.get(stat.productId)
    if (name === undefined || onList.has(stat.productId) || stat.dates.length < 2) continue

    const gaps = stat.dates.slice(1).map((at, i) => Math.max(1, (at - stat.dates[i]!) / DAY))
    const intervalDays = median(gaps)
    const typicalQty = median(stat.qtys)
    const lastDaysAgo = Math.max(0, (now.getTime() - stat.dates[stat.dates.length - 1]!) / DAY)
    const daysUntilDue = intervalDays - lastDaysAgo
    if (daysUntilDue > days) continue

    const qty = Math.max(1, Math.round(typicalQty * Math.max(1, days / intervalDays)))
    result.push({ productId: stat.productId, productName: name, qty, typicalQty, intervalDays, lastDaysAgo, daysUntilDue, purchases: stat.dates.length })
  }
  return result.sort((a, b) => a.daysUntilDue - b.daysUntilDue || a.productName.localeCompare(b.productName, 'pt'))
}
