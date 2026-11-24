import type { CSSProperties, ReactNode } from 'react'
import type { Offer, UnitKind } from '../../shared/types'
import { formatEuro } from '../../shared/units'
import { BASE_LABELS, NUTRITION_ROWS, formatDate, formatNumber, formatPackSize } from '../format'
import { staleLabel } from '../../shared/staleness'
import { describePriceChange } from '../priceChange'

type Props = {
  offer: Offer
  storeName: string
  kind: UnitKind
  cheapest?: boolean
  chosen?: boolean
  titleId?: string
  bar?: { ratio: number; deltaCents: number }
  storeIndex?: number
  children?: ReactNode
}

export function OfferRow({
  offer,
  storeName,
  kind,
  cheapest = false,
  chosen = false,
  titleId,
  bar,
  storeIndex,
  children,
}: Props) {
  const size = formatPackSize(offer)
  const nutrition = NUTRITION_ROWS.filter(({ key }) => offer.nutrition?.[key] !== undefined)
  const baseUnit = BASE_LABELS[kind]
  const amount = formatEuro(offer.pricePerBaseCents)
  const showBar = bar !== undefined && !cheapest
  const split = cheapest || showBar
  const change = describePriceChange(offer)
  const stale = staleLabel(offer.updatedAt)
  const deltaText = showBar && bar.deltaCents > 0 ? `${formatEuro(bar.deltaCents)}/${baseUnit}` : null

  const className = ['offer', cheapest && 'cheapest', chosen && 'chosen', storeIndex !== undefined && 'striped']
    .filter(Boolean)
    .join(' ')
  const style = storeIndex === undefined ? undefined : ({ '--store': `var(--store-${storeIndex})` } as CSSProperties)

  return (
    <li className={className} style={style}>
      <div className="offer-head">
        <p className="offer-title" id={titleId}>
          <strong>{storeName}</strong> <span>{offer.brand}</span>
        </p>
        {split ? (
          <div className="offer-price">
            <span className="visually-hidden">{`${amount}/${baseUnit}`}</span>
            <span className="offer-price-line" aria-hidden="true">
              <span className="num offer-amount">{amount}</span>
              <span className="offer-unit">{`/${baseUnit}`}</span>
            </span>
            {deltaText && (
              <span className="offer-delta">
                <span className="num" aria-hidden="true">{`+${deltaText}`}</span>
                <span className="visually-hidden">{`, ${deltaText} mais cara do que a mais barata`}</span>
              </span>
            )}
          </div>
        ) : (
          <p className="offer-price">
            <strong>{`${amount}/${baseUnit}`}</strong>
          </p>
        )}
      </div>

      {showBar && (
        <span
          className="price-bar"
          aria-hidden="true"
          style={{ '--ratio': String(Number(bar.ratio.toFixed(3))) } as CSSProperties}
        >
          <span className="price-bar-fill" />
        </span>
      )}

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

      {stale && (
        <p className="offer-stale">
          <span aria-hidden="true">⚠</span>
          <span>{stale}</span>
        </p>
      )}

      {change && (
        <p className={`offer-change ${change.direction}`}>
          <span aria-hidden="true">{change.direction === 'up' ? '▲' : '▼'}</span>
          <span>{`${change.direction === 'up' ? 'Subiu' : 'Desceu'} ${formatEuro(change.deltaCents)} desde ${formatDate(change.since)}`}</span>
        </p>
      )}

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
