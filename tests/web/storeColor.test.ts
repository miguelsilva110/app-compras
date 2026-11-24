import { describe, expect, it } from 'vitest'
import { storeColor } from '../../src/web/storeColor'

describe('storeColor', () => {
  it('returns the same color for the same id', () => {
    expect(storeColor('abc')).toEqual(storeColor('abc'))
  })

  it('spreads different ids over at least 4 palette indexes', () => {
    const indexes = new Set(Array.from({ length: 40 }, (_, i) => storeColor(`store-${i}`).index))
    expect(indexes.size).toBeGreaterThanOrEqual(4)
  })

  it('keeps the index within 0..7', () => {
    for (let i = 0; i < 200; i++) {
      const { index } = storeColor(`id-${i}`)
      expect(Number.isInteger(index)).toBe(true)
      expect(index).toBeGreaterThanOrEqual(0)
      expect(index).toBeLessThanOrEqual(7)
    }
  })

  it('accepts an empty id', () => {
    const { index, hue } = storeColor('')
    expect(index).toBeGreaterThanOrEqual(0)
    expect(index).toBeLessThanOrEqual(7)
    expect(Number.isFinite(hue)).toBe(true)
  })
})
