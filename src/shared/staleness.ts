export const STALE_DAYS = 60
const DAY_MS = 86_400_000

export function priceAgeDays(updatedAt: string, now: number = Date.now()): number {
  const time = Date.parse(updatedAt)
  if (Number.isNaN(time)) return 0
  return Math.max(0, Math.floor((now - time) / DAY_MS))
}

export const isStalePrice = (updatedAt: string, now: number = Date.now()): boolean => priceAgeDays(updatedAt, now) >= STALE_DAYS

export function staleLabel(updatedAt: string, now: number = Date.now()): string | null {
  const days = priceAgeDays(updatedAt, now)
  if (days < STALE_DAYS) return null
  const months = Math.floor(days / 30)
  return months >= 12 ? 'preço de há mais de 1 ano' : `preço de há ${months} meses`
}
