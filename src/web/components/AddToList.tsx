import { useState } from 'react'
import type { Product } from '../../shared/types'
import { normalizeText } from '../format'

type Props = {
  products: Product[]
  listedIds: Set<string>
  onAdd: (product: Product) => Promise<boolean>
}

export function AddToList({ products, listedIds, onAdd }: Props) {
  const [query, setQuery] = useState('')
  const needle = normalizeText(query)
  const matches =
    needle === ''
      ? []
      : products
          .filter((product) => normalizeText(product.name).includes(needle))
          .sort((a, b) => a.name.localeCompare(b.name, 'pt'))

  const add = async (product: Product) => {
    if (await onAdd(product)) setQuery('')
  }

  return (
    <div className="add-to-list">
      <h2>Adicionar à lista</h2>
      {products.length === 0 ? (
        <p className="empty">Ainda não tem produtos. Crie o primeiro no separador Produtos.</p>
      ) : (
        <>
          <div className="field">
            <label htmlFor="list-add-search">Adicionar produto</label>
            <input
              id="list-add-search"
              type="search"
              value={query}
              autoComplete="off"
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          {needle !== '' && matches.length === 0 && <p className="empty">Nenhum produto encontrado.</p>}
          <ul className="rows product-list">
            {matches.map((product) => (
              <li key={product.id}>
                {listedIds.has(product.id) ? (
                  <div className="product-listed">
                    <span>{product.name}</span>
                    <span className="muted">Já na lista</span>
                  </div>
                ) : (
                  <button type="button" className="product-button" onClick={() => void add(product)}>
                    {product.name}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
