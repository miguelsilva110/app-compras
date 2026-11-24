import { emojiFor } from '../../shared/emoji'
import type { Product } from '../../shared/types'
import { useAppData } from '../appData'

export function ProductIcon({ product }: { product: Product }) {
  const { snapshot } = useAppData()
  const emoji = emojiFor(product, snapshot.categories)
  return emoji ? (
    <span className="product-icon" aria-hidden="true">
      {emoji}
    </span>
  ) : null
}
