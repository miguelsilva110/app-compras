import { describe, expect, it } from 'vitest'
import {
  formatEuro,
  isUnitCompatible,
  normalizeBrand,
  parsePriceInput,
  pricePerBase,
  toBaseQty,
  unitKind,
} from '../../src/shared/units'

describe('unitKind', () => {
  it('maps each unit to its kind', () => {
    expect(unitKind('g')).toBe('weight')
    expect(unitKind('kg')).toBe('weight')
    expect(unitKind('ml')).toBe('volume')
    expect(unitKind('l')).toBe('volume')
    expect(unitKind('un')).toBe('count')
  })
})

describe('isUnitCompatible', () => {
  it('accepts units of the product kind', () => {
    expect(isUnitCompatible('weight', 'g')).toBe(true)
    expect(isUnitCompatible('weight', 'kg')).toBe(true)
    expect(isUnitCompatible('volume', 'ml')).toBe(true)
    expect(isUnitCompatible('count', 'un')).toBe(true)
  })

  it('rejects units of another kind', () => {
    expect(isUnitCompatible('weight', 'ml')).toBe(false)
    expect(isUnitCompatible('volume', 'kg')).toBe(false)
    expect(isUnitCompatible('count', 'g')).toBe(false)
  })
})

describe('pricePerBase', () => {
  it('converts grams to cents per kg', () => {
    expect(pricePerBase(95, 500, 'g')).toBe(190)
  })

  it('keeps cents per kg for kg', () => {
    expect(pricePerBase(190, 1, 'kg')).toBe(190)
  })

  it('keeps cents per litre for l', () => {
    expect(pricePerBase(79, 1, 'l')).toBe(79)
  })

  it('converts millilitres to cents per litre', () => {
    expect(pricePerBase(300, 250, 'ml')).toBe(1200)
  })

  it('divides by the number of units for un', () => {
    expect(pricePerBase(250, 6, 'un')).toBeCloseTo(41.67, 2)
  })

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('throws for quantity %s', (qty) => {
    expect(() => pricePerBase(100, qty, 'g')).toThrow()
  })
})

describe('parsePriceInput', () => {
  it('accepts a comma or a dot as decimal separator', () => {
    expect(parsePriceInput('1,89')).toBe(189)
    expect(parsePriceInput('1.89')).toBe(189)
  })

  it('accepts whole and one-decimal values and surrounding spaces', () => {
    expect(parsePriceInput('2')).toBe(200)
    expect(parsePriceInput('0,5')).toBe(50)
    expect(parsePriceInput(' 1,89 ')).toBe(189)
  })

  it('avoids floating point drift', () => {
    expect(parsePriceInput('1,15')).toBe(115)
    expect(parsePriceInput('19,99')).toBe(1999)
  })

  it.each(['0', '0,00', '-1', '', 'abc', '1,899', '1,2,3', '1e3'])('returns null for %j', (text) => {
    expect(parsePriceInput(text)).toBeNull()
  })

  it('enforces the upper bound of 100 000 €', () => {
    expect(parsePriceInput('99999,99')).toBe(9999999)
    expect(parsePriceInput('100000')).toBeNull()
  })
})

describe('formatEuro', () => {
  it('formats cents with a decimal comma and euro sign', () => {
    expect(formatEuro(189)).toBe('1,89 €')
    expect(formatEuro(5)).toBe('0,05 €')
    expect(formatEuro(200)).toBe('2,00 €')
  })

  it('rounds fractional cents before splitting', () => {
    expect(formatEuro(199.6)).toBe('2,00 €')
    expect(formatEuro(199.4)).toBe('1,99 €')
    expect(formatEuro(189.5)).toBe('1,90 €')
  })
})

describe('normalizeBrand', () => {
  it('trims and lowercases', () => {
    expect(normalizeBrand('  MiMosa ')).toBe('mimosa')
  })
})

describe('toBaseQty', () => {
  it('converts a pack quantity to kg, l or un', () => {
    expect(toBaseQty(500, 'g')).toBe(0.5)
    expect(toBaseQty(1.5, 'kg')).toBe(1.5)
    expect(toBaseQty(330, 'ml')).toBe(0.33)
    expect(toBaseQty(2, 'l')).toBe(2)
    expect(toBaseQty(6, 'un')).toBe(6)
  })

  it('gives the same value for equivalent quantities', () => {
    expect(toBaseQty(1000, 'ml')).toBe(toBaseQty(1, 'l'))
    expect(toBaseQty(100, 'g')).toBe(toBaseQty(0.1, 'kg'))
  })
})
