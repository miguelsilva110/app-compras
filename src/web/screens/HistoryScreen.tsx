import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { PurchaseItem, PurchaseTrip, Store } from '../../shared/types'
import { formatEuro } from '../../shared/units'
import { OfflineError, UnauthorizedError, api } from '../api'
import { SpendingSummary } from '../components/SpendingSummary'
import { centsToText, errorMessage, formatDate, formatNumber } from '../format'

type Page = { trips: PurchaseTrip[]; nextBefore: string | null }

type Props = { onSignedOut: () => void; stores?: Store[]; onChanged?: () => void }

type EditorProps = { item: PurchaseItem; stores: Store[]; busy: boolean; onSave: (body: unknown) => void; onCancel: () => void }

function ItemEditor({ item, stores, busy, onSave, onCancel }: EditorProps) {
  const [storeId, setStoreId] = useState(item.storeId ?? '')
  const [price, setPrice] = useState(item.unitPriceCents === null ? '' : centsToText(item.unitPriceCents))
  const [qty, setQty] = useState(formatNumber(item.qty))
  const [problem, setProblem] = useState<string | null>(null)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const qtyValue = Number(qty.replace(',', '.'))
    if (!Number.isFinite(qtyValue) || qtyValue <= 0) {
      setProblem('Quantidade inválida.')
      return
    }
    setProblem(null)
    onSave({ storeId: storeId || null, price: price.trim() === '' ? null : price.trim(), qty: qtyValue })
  }

  return (
    <form className="trip-edit" onSubmit={submit} aria-label={`Corrigir ${item.productName}`}>
      <div className="field">
        <label htmlFor={`qty-${item.id}`}>Quantidade</label>
        <input id={`qty-${item.id}`} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor={`price-${item.id}`}>Preço pago (por embalagem)</label>
        <input id={`price-${item.id}`} inputMode="decimal" value={price} placeholder="sem preço" onChange={(e) => setPrice(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor={`store-${item.id}`}>Loja</label>
        <select id={`store-${item.id}`} value={storeId} onChange={(e) => setStoreId(e.target.value)}>
          <option value="">Sem loja</option>
          {stores.map((store) => (
            <option key={store.id} value={store.id}>
              {store.name}
            </option>
          ))}
        </select>
      </div>
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      <div className="actions">
        <button type="submit" className="button primary" disabled={busy}>
          Guardar
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  )
}

export function HistoryScreen({ onSignedOut, stores = [], onChanged = () => {} }: Props) {
  const [trips, setTrips] = useState<PurchaseTrip[] | null>(null)
  const [nextBefore, setNextBefore] = useState<string | null>(null)
  const [offline, setOffline] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [view, setView] = useState<'trips' | 'summary'>('trips')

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

  const change = async (method: string, path: string, body: unknown, done?: string) => {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      await api.send(method, path, body)
      setEditing(null)
      setConfirmDelete(null)
      if (done) setMessage(done)
      await load(null)
      onChanged()
    } catch (e) {
      if (e instanceof UnauthorizedError) onSignedOut()
      else setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="screen" aria-busy={loading}>
      <h1>Histórico</h1>

      <div className="field group-by" role="group" aria-label="Ver">
        {(['trips', 'summary'] as const).map((option) => (
          <button key={option} type="button" className={`button${view === option ? ' primary' : ''}`} aria-pressed={view === option} onClick={() => setView(option)}>
            {option === 'trips' ? 'Compras' : 'Resumo de gastos'}
          </button>
        ))}
      </div>

      {view === 'summary' && <SpendingSummary onSignedOut={onSignedOut} />}

      {view === 'trips' && (
        <>
      {offline && <p className="notice">O histórico precisa de ligação.</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {message && (
        <p className="success" role="status">
          {message}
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
                      {editing === item.id ? (
                        <ItemEditor
                          item={item}
                          stores={stores}
                          busy={busy}
                          onCancel={() => setEditing(null)}
                          onSave={(body) => void change('PATCH', `/api/purchases/items/${item.id}`, body, 'Compra corrigida')}
                        />
                      ) : (
                        <span className="actions">
                          <button type="button" className="button" aria-label={`Corrigir ${item.productName}`} onClick={() => setEditing(item.id)}>
                            Corrigir
                          </button>
                          <button
                            type="button"
                            className="button"
                            aria-label={`Apagar linha ${item.productName}`}
                            disabled={busy}
                            onClick={() => void change('DELETE', `/api/purchases/items/${item.id}`, undefined, 'Linha apagada')}
                          >
                            Apagar
                          </button>
                        </span>
                      )}
                    </li>
                  ))}
                  {trip.unpricedCount > 0 && <li className="muted">{`${trip.unpricedCount} sem preço, não incluídos no total`}</li>}
                </ul>
              )}
              {open &&
                (confirmDelete === trip.id ? (
                  <div className="confirm">
                    <p>Apagar esta compra? Deixa de contar no histórico.</p>
                    <div className="actions">
                      <button type="button" className="button danger" disabled={busy} onClick={() => void change('DELETE', `/api/purchases/trips/${trip.id}`, undefined, 'Compra apagada')}>
                        Confirmar apagar
                      </button>
                      <button type="button" className="button" onClick={() => setConfirmDelete(null)}>
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="actions">
                    <button
                      type="button"
                      className="button"
                      disabled={busy}
                      onClick={() => void change('POST', `/api/purchases/trips/${trip.id}/restore`, {}, 'Itens repostos na lista')}
                    >
                      Voltar a pôr na lista
                    </button>
                    <button type="button" className="button" onClick={() => setConfirmDelete(trip.id)}>
                      Apagar compra
                    </button>
                  </div>
                ))}
            </li>
          )
        })}
      </ul>

      {nextBefore && (
        <button type="button" className="button" disabled={loading} onClick={() => void load(nextBefore)}>
          Carregar mais
        </button>
      )}
        </>
      )}
    </section>
  )
}
