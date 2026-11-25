import { useState, type FormEvent } from 'react'
import type { Store } from '../../shared/types'
import { useAppData } from '../appData'
import { errorMessage, formatNumber } from '../format'
import { useWrite } from '../useWrite'

const dateLabel = (value: string) => value.split('-').reverse().join('/')

export function discountSummary(store: Store): string | null {
  const d = store.discount
  if (!d) return null
  return `−${formatNumber(d.percent)}%${d.until ? ` até ${dateLabel(d.until)}` : ''}${d.note ? ` · ${d.note}` : ''}`
}

export function StoreDiscount({ store }: { store: Store }) {
  const { mutate } = useAppData()
  const { busy, error, run } = useWrite()
  const [open, setOpen] = useState(false)
  const [percent, setPercent] = useState(store.discount ? formatNumber(store.discount.percent) : '')
  const [until, setUntil] = useState(store.discount?.until ?? '')
  const [note, setNote] = useState(store.discount?.note ?? '')
  const [problem, setProblem] = useState<string | null>(null)

  const save = (event: FormEvent) => {
    event.preventDefault()
    const value = Number(percent.trim().replace(',', '.'))
    if (!Number.isFinite(value) || value <= 0 || value > 90) {
      setProblem('Indique uma percentagem entre 1 e 90.')
      return
    }
    setProblem(null)
    void run(async () => {
      await mutate('PUT', `/api/stores/${store.id}/discount`, { percent: value, until: until || null, note: note.trim() })
      setOpen(false)
    })
  }

  const remove = () =>
    void run(async () => {
      await mutate('PUT', `/api/stores/${store.id}/discount`, { percent: null })
      setPercent('')
      setUntil('')
      setNote('')
      setOpen(false)
    })

  const summary = discountSummary(store)

  return (
    <div className="store-discount">
      {summary && <p className="muted">{`Desconto: ${summary}`}</p>}
      {!open ? (
        <button type="button" className="button sm" aria-label={`Desconto de ${store.name}`} onClick={() => setOpen(true)}>
          {summary ? 'Editar desconto' : 'Adicionar desconto'}
        </button>
      ) : (
        <form className="trip-edit" onSubmit={save} aria-label={`Desconto de ${store.name}`}>
          <div className="field">
            <label htmlFor={`disc-pct-${store.id}`}>Desconto em toda a compra (%)</label>
            <input id={`disc-pct-${store.id}`} inputMode="decimal" value={percent} placeholder="15" onChange={(e) => setPercent(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor={`disc-until-${store.id}`}>Válido até (opcional)</label>
            <input id={`disc-until-${store.id}`} type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor={`disc-note-${store.id}`}>Nota (cartão, cupão…)</label>
            <input id={`disc-note-${store.id}`} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          {(problem || error) && (
            <p className="error" role="alert">
              {problem ?? error ?? errorMessage(null)}
            </p>
          )}
          <div className="actions">
            <button type="submit" className="button sm primary" disabled={busy}>
              Guardar desconto
            </button>
            {store.discount && (
              <button type="button" className="button sm danger" disabled={busy} onClick={remove}>
                Remover desconto
              </button>
            )}
            <button type="button" className="button sm" onClick={() => setOpen(false)}>
              Cancelar
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
