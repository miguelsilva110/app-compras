import { describe, expect, it } from 'vitest'
import { normalizeName } from '../../src/shared/names'

describe('normalizeName', () => {
  it('ignora maiúsculas e espaços a mais', () => {
    expect(normalizeName('  Leite  Soja ')).toBe(normalizeName('leite soja'))
  })
  it('ignora acentos', () => {
    expect(normalizeName('Maçã')).toBe('maca')
  })
  it('texto vazio dá texto vazio', () => {
    expect(normalizeName('   ')).toBe('')
  })
})
