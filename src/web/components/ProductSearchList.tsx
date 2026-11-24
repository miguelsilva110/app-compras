import { useState } from 'react'
import type { Product } from '../../shared/types'
import { normalizeText } from '../format'
import { ProductIcon } from './ProductIcon'

type Props = {
  products: Product[]
  onSelect: (product: Product) => void
}

export function ProductSearchList({ products, onSelect }: Props) {
  const [query, setQuery] = useState('')
  const needle = normalizeText(query)
  const matches = products
    .filter((product) => normalizeText(product.name).includes(needle))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt'))

  return (
    <>
      {products.length === 0 ? (
        <p className="empty">Ainda não tem produtos. Crie o primeiro no separador Produtos.</p>
      ) : (
        <>
          <div className="field">
            <label htmlFor="product-search">Pesquisar produto</label>
            <input
              id="product-search"
              type="search"
              value={query}
              autoComplete="off"
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          {matches.length === 0 && <p className="empty">Nenhum produto encontrado.</p>}
          <ul className="rows product-list">
            {matches.map((product) => (
              <li key={product.id}>
                <button type="button" className="product-button" onClick={() => onSelect(product)}>
                  <ProductIcon product={product} />
                  {product.name}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}
