import { useCallback, useEffect, useState } from 'react'
import type { PurchaseTrip } from '../../shared/types'
import { formatEuro } from '../../shared/units'
import { OfflineError, UnauthorizedError, api } from '../api'
import { errorMessage, formatDate, formatNumber } from '../format'

type Page = { trips: PurchaseTrip[]; nextBefore: string | null }

type Props = { onSignedOut: () => void }

export function HistoryScreen({ onSignedOut }: Props) {
  const [trips, setTrips] = useState<PurchaseTrip[] | null>(null)
  const [nextBefore, setNextBefore] = useState<string | null>(null)
  const [offline, setOffline] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)

  const load = useCallback(
    async (before: string | null) => {
      setLoading(true)
      setError(null)
      setOffline(false)
      try {
        const query = before ? `?limit=20&before=${encodeURIComponent(before)}` : '?limit=20'
        const page = await api.get<Page>(`/api/purchases${query}`)
        setTrips((current) => {
          const known = new Set((before ? (current ?? []) : []).map((trip) => trip.id))
          return [...(before ? (current ?? []) : []), ...page.trips.filter((trip) => !known.has(trip.id))]
        })
        setNextBefore(page.nextBefore)
      } catch (e) {
        if (e instanceof UnauthorizedError) onSignedOut()
        else if (e instanceof OfflineError) setOffline(true)
        else setError(errorMessage(e))
      } finally {
        setLoading(false)
      }
    },
    [onSignedOut],
  )

  useEffect(() => {
    void load(null)
  }, [load])

  return (
    <section className="screen" aria-busy={loading}>
      <h1>Histórico</h1>

      {offline && <p className="notice">O histórico precisa de ligação.</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {trips !== null && trips.length === 0 && !offline && (
        <div className="empty-state">
          <p>
            <strong>Ainda não há compras</strong>
          </p>
          <p className="muted">Marque itens como comprados na Lista e carregue em Concluir compras. Ficam guardados aqui.</p>
        </div>
      )}

      <ul className="rows">
        {(trips ?? []).map((trip) => {
          const open = openId === trip.id
          const summary = `${formatDate(trip.boughtAt)}${trip.storeNames.length > 0 ? ` · ${trip.storeNames.join(', ')}` : ''}`
          return (
            <li key={trip.id} className="trip">
              <button type="button" className="trip-head" aria-expanded={open} onClick={() => setOpenId(open ? null : trip.id)}>
                <span>{summary}</span>
                <span className="num">{formatEuro(trip.totalCents)}</span>
              </button>
              {open && (
                <ul className="trip-items">
                  {trip.items.map((item) => (
                    <li key={item.id}>
                      <span>
                        {formatNumber(item.qty)} × {item.productName}
                        {item.storeName && <span className="muted"> ({item.storeName})</span>}
                      </span>
                      <span className="num">{item.unitPriceCents === null ? 'sem preço' : formatEuro(Math.round(item.qty * item.unitPriceCents))}</span>
                    </li>
                  ))}
                  {trip.unpricedCount > 0 && <li className="muted">{`${trip.unpricedCount} sem preço, não incluídos no total`}</li>}
                </ul>
              )}
            </li>
          )
        })}
      </ul>

      {nextBefore && (
        <button type="button" className="button" disabled={loading} onClick={() => void load(nextBefore)}>
          Carregar mais
        </button>
      )}
    </section>
  )
}
