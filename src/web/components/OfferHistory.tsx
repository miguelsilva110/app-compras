import { useState } from 'react'
import type { PricePoint } from '../../shared/types'
import { formatEuro } from '../../shared/units'
import { OfflineError, UnauthorizedError, api } from '../api'
import { errorMessage, formatDate } from '../format'
import { PriceChart } from './PriceChart'

type Props = { offerId: string; unitLabel: string }

export function OfferHistory({ offerId, unitLabel }: Props) {
  const [points, setPoints] = useState<PricePoint[] | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const load = () => {
    if (points !== null) return
    setMessage(null)
    api
      .get<{ points: PricePoint[] }>(`/api/offers/${offerId}/history`)
      .then((res) => setPoints(res.points))
      .catch((e: unknown) => {
        if (e instanceof OfflineError) setMessage('O histórico de preços precisa de ligação.')
        else if (!(e instanceof UnauthorizedError)) setMessage(errorMessage(e))
      })
  }

  return (
    <details className="details" onToggle={(event) => event.currentTarget.open && load()}>
      <summary>Histórico de preços</summary>
      {message && <p className="muted">{message}</p>}
      {points && (
        <>
          <PriceChart points={points} unitLabel={unitLabel} />
          <ul className="trip-items">
            {[...points].reverse().map((p, i) => (
              <li key={`${p.recordedAt}-${i}`}>
                <span>{formatDate(p.recordedAt)}</span>
                <span className="num">{formatEuro(p.priceCents)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </details>
  )
}
