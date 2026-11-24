import { describe, expect, it } from 'vitest'
import { emojiFor, isSingleEmoji } from '../../src/shared/emoji'
import type { Category, Product } from '../../src/shared/types'

describe('isSingleEmoji', () => {
  it('isSingleEmoji aceita 🥛, 🇵🇹, 👨‍👩‍👧 e 👍🏽', () => {
    for (const emoji of ['🥛', '🇵🇹', '👨‍👩‍👧', '👍🏽']) expect(isSingleEmoji(emoji), emoji).toBe(true)
  })

  it('isSingleEmoji recusa "", "a", "leite", "🥛🥛" e " 🥛 "', () => {
    for (const text of ['', 'a', 'leite', '🥛🥛', ' 🥛 ']) expect(isSingleEmoji(text), text).toBe(false)
  })
})

describe('emojiFor', () => {
  const categories: Category[] = [{ id: 'c1', name: 'Laticínios', emoji: '🥛' }]
  const product = (patch: Partial<Product>): Product => ({
    id: 'p1',
    name: 'Leite',
    kind: 'volume',
    categoryId: null,
    emoji: null,
    ...patch,
  })

  it('emojiFor usa o do produto, senão o da categoria, senão null', () => {
    expect(emojiFor(product({ emoji: '🐄', categoryId: 'c1' }), categories)).toBe('🐄')
    expect(emojiFor(product({ categoryId: 'c1' }), categories)).toBe('🥛')
    expect(emojiFor(product({}), categories)).toBeNull()
    expect(emojiFor(product({ categoryId: 'inexistente' }), categories)).toBeNull()
  })
})
