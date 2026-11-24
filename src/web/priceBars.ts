const MIN_RATIO = 0.18

export function priceBars(pricesPerBase: number[]): Array<{ ratio: number; deltaCents: number }> {
  const valid = pricesPerBase.filter((price) => Number.isFinite(price) && price > 0)
  const min = Math.min(...valid)
  const max = Math.max(...valid)
  const roundedMin = Math.round(min)

  return pricesPerBase.map((price) => {
    if (!Number.isFinite(price) || price <= 0) return { ratio: MIN_RATIO, deltaCents: 0 }
    return { ratio: Math.max(MIN_RATIO, price / max), deltaCents: Math.round(price) - roundedMin }
  })
}
