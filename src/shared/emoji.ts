import type { Category, Product } from './types'

const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

export function isSingleEmoji(text: string): boolean {
  const segments = [...segmenter.segment(text)]
  return segments.length === 1 && EMOJI.test(text)
}

export function emojiFor(product: Product, categories: Category[]): string | null {
  if (product.emoji) return product.emoji
  const category = categories.find((c) => c.id === product.categoryId)
  return category?.emoji ?? null
}
