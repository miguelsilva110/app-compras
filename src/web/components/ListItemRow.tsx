import { useId } from 'react'
import type { groupList } from '../../shared/compare'
import { staleLabel } from '../../shared/staleness'
import { formatEuro } from '../../shared/units'
import { BASE_LABELS, formatNumber, formatPackSize } from '../format'
import { ProductIcon } from './ProductIcon'

export type ListEntry = ReturnType<typeof groupList>[number]['items'][number]

type Props = {
  entry: ListEntry
  onToggle: () => void
  onQty: (qty: number) => void
  onRemove: () => void
  onChooseOffer: () => void
  storeName?: string | null
  onConfirmPrice?: () => void
}

export function ListItemRow({ entry, onToggle, onQty, onRemove, onChooseOffer, storeName, onConfirmPrice }: Props) {
  const { item, product, offer } = entry
  const nameId = useId()
  const stale = offer ? staleLabel(offer.updatedAt) : null
  const size = offer?.priceMode === 'pack' ? formatPackSize(offer) : null

  return (
    <li className={`list-item${item.bought ? ' bought' : ''}`}>
      <div className="list-item-row">
        <label className="list-item-main">
          <input type="checkbox" checked={item.bought} aria-labelledby={nameId} onChange={onToggle} />
          <span className="list-item-text">
            <span id={nameId} className="list-item-name">
              <ProductIcon product={product} />
              {product.name}
            </span>
            {offer && (
              <span className="list-item-offer">
                {storeName && <span className="list-item-store">{storeName}</span>}
                {offer.brand && <span>{offer.brand}</span>}
                {size && <span>{size}</span>}
                {size && <span className="num list-item-pack">{formatEuro(offer.priceCents)}</span>}
                <span className="num list-item-unit">{`${formatEuro(offer.pricePerBaseCents)}/${BASE_LABELS[product.kind]}`}</span>
              </span>
            )}
          </span>
        </label>
        <div className="stepper" role="group" aria-label={`Quantidade de ${product.name}`}>
          <button
            type="button"
            className="button sm"
            disabled={item.qty <= 1}
            aria-label={`Diminuir quantidade de ${product.name}`}
            onClick={() => onQty(item.qty - 1)}
          >
            −
          </button>
          <span className="visually-hidden">Quantidade:</span>
          <span className="qty-value">{formatNumber(item.qty)}</span>
          <button type="button" className="button sm" aria-label={`Aumentar quantidade de ${product.name}`} onClick={() => onQty(item.qty + 1)}>
            +
          </button>
        </div>
        <button type="button" className="button sm icon-button" aria-label={`Remover ${product.name}`} onClick={onRemove}>
          <span aria-hidden="true">✕</span>
        </button>
      </div>

      {offer && stale && (
        <p className="list-item-notice offer-stale">
          <span>
            <span aria-hidden="true">⚠ </span>
            {stale}
          </span>
          {onConfirmPrice && (
            <button type="button" className="button sm" onClick={onConfirmPrice} aria-label={`Confirmar preço de ${product.name}`}>
              Confirmar preço
            </button>
          )}
        </p>
      )}

      {!offer && (
        <p className="list-item-notice">
          <span className="muted">Sem oferta escolhida</span>
          <button type="button" className="button sm primary" onClick={onChooseOffer} aria-label={`Escolher oferta para ${product.name}`}>
            Escolher oferta
          </button>
        </p>
      )}
    </li>
  )
}
