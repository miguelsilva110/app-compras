import { describe, expect, it } from 'vitest'
import { isStalePrice, priceAgeDays, staleLabel } from '../../src/shared/staleness'

const now = Date.parse('2026-11-24T12:00:00Z')
const ago = (days: number) => new Date(now - days * 86_400_000).toISOString()

describe('staleness', () => {
  it('conta dias e marca desatualizado a partir de 60', () => {
    expect(priceAgeDays(ago(10), now)).toBe(10)
    expect(isStalePrice(ago(59), now)).toBe(false)
    expect(isStalePrice(ago(60), now)).toBe(true)
  })
  it('etiqueta em meses', () => {
    expect(staleLabel(ago(30), now)).toBeNull()
    expect(staleLabel(ago(95), now)).toBe('preço de há 3 meses')
    expect(staleLabel(ago(400), now)).toBe('preço de há mais de 1 ano')
  })
  it('datas inválidas não dão aviso', () => {
    expect(staleLabel('x', now)).toBeNull()
  })
})
