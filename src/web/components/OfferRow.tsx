import type { ReactNode } from 'react'
import type { Offer, UnitKind } from '../../shared/types'
import { formatEuro } from '../../shared/units'
import { BASE_LABELS, NUTRITION_ROWS, formatDate, formatNumber, formatPackSize } from '../format'

type Props = {
  offer: Offer
  storeName: string
  kind: UnitKind
  cheapest?: boolean
  chosen?: boolean
  titleId?: string
  children?: ReactNode
}

export function OfferRow({ offer, storeName, kind, cheapest = false, chosen = false, titleId, children }: Props) {
  const size = formatPackSize(offer)
  const nutrition = NUTRITION_ROWS.filter(({ key }) => offer.nutrition?.[key] !== undefined)

  return (
    <li className={`offer${chosen ? ' chosen' : ''}`}>
      <div className="offer-head">
        <p className="offer-title" id={titleId}>
          <strong>{storeName}</strong> <span>{offer.brand}</span>
        </p>
        <p className="offer-price">
          <strong>{`${formatEuro(offer.pricePerBaseCents)}/${BASE_LABELS[kind]}`}</strong>
        </p>
      </div>

      {(cheapest || chosen) && (
        <p className="badges">
          {cheapest && <span className="badge">Mais barata</span>}
          {chosen && <span className="badge chosen-badge">Escolhida</span>}
        </p>
      )}

      <p className="offer-meta">
        {offer.priceMode === 'pack' && size && (
          <>
            <span>{size}</span>
            <span className="num">{formatEuro(offer.priceCents)}</span>
          </>
        )}
        {offer.quality !== null && (
          <>
            <span aria-hidden="true">{`★ ${offer.quality}/5`}</span>
            <span className="visually-hidden">{`Nota: ${offer.quality} de 5`}</span>
          </>
        )}
        <span>{formatDate(offer.updatedAt)}</span>
      </p>

      {offer.notes && <p className="muted offer-notes">{offer.notes}</p>}

      {nutrition.length > 0 && (
        <details className="details">
          <summary>Nutrição</summary>
          <p className="muted hint">Nutrição por 100 g/ml</p>
          <dl className="nutrition">
            {nutrition.map(({ key, label, unit }) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{`${formatNumber(offer.nutrition?.[key] ?? 0)} ${unit}`}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}

      {children}
    </li>
  )
}
