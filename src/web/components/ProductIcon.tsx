import { emojiFor } from '../../shared/emoji'
import type { Product } from '../../shared/types'
import { useAppData } from '../appData'

export function photoUrl(product: Pick<Product, 'id' | 'photoVersion'>): string | null {
  return product.photoVersion ? `/api/products/${product.id}/photo?v=${encodeURIComponent(product.photoVersion)}` : null
}

export function ProductIcon({ product, large = false }: { product: Product; large?: boolean }) {
  const { snapshot } = useAppData()
  const url = photoUrl(product)
  if (url) return <img className={`product-photo${large ? ' large' : ''}`} src={url} alt="" loading="lazy" />
  const emoji = emojiFor(product, snapshot.categories)
  return emoji ? (
    <span className="product-icon" aria-hidden="true">
      {emoji}
    </span>
  ) : null
}
