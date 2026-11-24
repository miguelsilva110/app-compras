import { describe, expect, it } from 'vitest'
import { priceBars } from '../../src/web/priceBars'

describe('priceBars', () => {
  it('scales each price against the most expensive and reports the delta to the cheapest', () => {
    const bars = priceBars([75, 95, 79])
    expect(bars.map((b) => b.ratio)).toEqual([75 / 95, 1, 79 / 95])
    expect(bars.map((b) => b.deltaCents)).toEqual([0, 20, 4])
  })

  it('gives full bars and no delta when prices are equal', () => {
    const bars = priceBars([100, 100])
    expect(bars.map((b) => b.ratio)).toEqual([1, 1])
    expect(bars.map((b) => b.deltaCents)).toEqual([0, 0])
  })

  it('computes the delta from the displayed (rounded) prices, as whole cents', () => {
    expect(priceBars([99.5, 100.4]).map((b) => b.deltaCents)).toEqual([0, 0])
    expect(priceBars([99.4, 99.6]).map((b) => b.deltaCents)).toEqual([0, 1])
    expect(priceBars([99.6, 150.4, 99.4]).map((b) => b.deltaCents)).toEqual([1, 51, 0])
    expect(priceBars([99.4, 99.6, 150.4]).every((b) => Number.isInteger(b.deltaCents))).toBe(true)
  })

  it('never goes below the minimum ratio', () => {
    expect(priceBars([10, 999])[0]?.ratio).toBe(0.18)
  })

  it('returns an empty list for empty input', () => {
    expect(priceBars([])).toEqual([])
  })

  it('treats zero as no bar and ignores it for the scale', () => {
    expect(priceBars([0, 50])).toEqual([
      { ratio: 0.18, deltaCents: 0 },
      { ratio: 1, deltaCents: 0 },
    ])
  })

  it('treats non-finite and negative values as no bar', () => {
    expect(priceBars([Number.NaN, 50, Number.POSITIVE_INFINITY, -3, 100])).toEqual([
      { ratio: 0.18, deltaCents: 0 },
      { ratio: 0.5, deltaCents: 0 },
      { ratio: 0.18, deltaCents: 0 },
      { ratio: 0.18, deltaCents: 0 },
      { ratio: 1, deltaCents: 50 },
    ])
  })

  it('handles input with no valid prices', () => {
    expect(priceBars([0, Number.NaN])).toEqual([
      { ratio: 0.18, deltaCents: 0 },
      { ratio: 0.18, deltaCents: 0 },
    ])
  })
})
