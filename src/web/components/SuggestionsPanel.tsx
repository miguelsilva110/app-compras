import { useState } from 'react'
import type { ReviewedItem, Suggestion } from '../../shared/suggestions'
import { OfflineError, UnauthorizedError, api } from '../api'
import { useAppData } from '../appData'
import { errorMessage, formatNumber } from '../format'
import { useAiReady } from '../useAiReady'

type Row = { productId: string; productName: string; qty: number; reason: string; checked: boolean }

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)

function reasonFor(s: Suggestion): string {
  const every = Math.max(1, Math.round(s.intervalDays))
  const last = Math.round(s.lastDaysAgo)
  return `compras de ${every} em ${every} ${plural(every, 'dia', 'dias')}, última há ${last} ${plural(last, 'dia', 'dias')}`
}

type Props = { onClose: () => void; onSignedOut: () => void }

export function SuggestionsPanel({ onClose, onSignedOut }: Props) {
  const { mutate } = useAppData()
  const aiReady = useAiReady()
  const [days, setDays] = useState('7')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reviewed, setReviewed] = useState(false)

  const valid = /^\d+$/.test(days.trim()) && Number(days) >= 1 && Number(days) <= 60

  async function guard(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      await action()
    } catch (e) {
      if (e instanceof UnauthorizedError) onSignedOut()
      else if (e instanceof OfflineError) setError('As sugestões precisam de ligação.')
      else setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const load = () =>
    guard(async () => {
      const res = await api.get<{ suggestions: Suggestion[] }>(`/api/suggestions?days=${Number(days)}`)
      setReviewed(false)
      setRows(res.suggestions.map((s) => ({ productId: s.productId, productName: s.productName, qty: s.qty, reason: reasonFor(s), checked: true })))
      if (res.suggestions.length === 0) setMessage('Sem sugestões. São precisas pelo menos 2 compras do mesmo produto no histórico.')
    })

  const review = () =>
    guard(async () => {
      const res = await api.send<{ items: ReviewedItem[]; removed: string[] }>('POST', '/api/suggestions/review', { days: Number(days) }, 60_000)
      setReviewed(true)
      setRows(
        res.items.map((item) => ({
          productId: item.productId,
          productName: item.productName,
          qty: item.qty,
          reason: item.reason ? `IA: ${item.reason}` : 'IA',
          checked: true,
        })),
      )
      setMessage(res.removed.length > 0 ? `A IA retirou ${res.removed.length} ${plural(res.removed.length, 'sugestão', 'sugestões')}.` : null)
    })

  const add = () =>
    guard(async () => {
      const chosen = (rows ?? []).filter((row) => row.checked && row.qty > 0)
      for (const row of chosen) await mutate('POST', '/api/list', { productId: row.productId, qty: row.qty })
      setRows((current) => (current ?? []).filter((row) => !chosen.includes(row)))
      setMessage(`${chosen.length} ${plural(chosen.length, 'produto adicionado', 'produtos adicionados')} à lista.`)
    })

  const update = (productId: string, patch: Partial<Row>) =>
    setRows((current) => (current ?? []).map((row) => (row.productId === productId ? { ...row, ...patch } : row)))

  const selected = (rows ?? []).filter((row) => row.checked).length

  return (
    <section className="suggestions" aria-label="Compras para vários dias">
      <h2>Compras para quantos dias?</h2>
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault()
          if (valid) void load()
        }}
      >
        <label className="visually-hidden" htmlFor="suggest-days">
          Número de dias
        </label>
        <input id="suggest-days" type="number" inputMode="numeric" min={1} max={60} value={days} onChange={(event) => setDays(event.target.value)} />
        <button type="submit" className="button primary" disabled={busy || !valid}>
          Ver sugestões
        </button>
        <button type="button" className="button" onClick={onClose}>
          Fechar
        </button>
      </form>
      {!valid && days !== '' && <p className="field-error">Indique entre 1 e 60 dias.</p>}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}

      {rows && rows.length > 0 && (
        <>
          <ul className="rows suggestion-rows">
            {rows.map((row) => (
              <li key={row.productId} className="row suggestion-row">
                <label className="choice">
                  <input type="checkbox" checked={row.checked} onChange={(event) => update(row.productId, { checked: event.target.checked })} />
                  <span>
                    <strong>{row.productName}</strong>
                    <span className="muted"> · {row.reason}</span>
                  </span>
                </label>
                <div className="stepper" role="group" aria-label={`Quantidade de ${row.productName}`}>
                  <button type="button" className="button" disabled={row.qty <= 1} aria-label={`Diminuir quantidade de ${row.productName}`} onClick={() => update(row.productId, { qty: row.qty - 1 })}>
                    −
                  </button>
                  <span className="qty-value">{formatNumber(row.qty)}</span>
                  <button type="button" className="button" aria-label={`Aumentar quantidade de ${row.productName}`} onClick={() => update(row.productId, { qty: row.qty + 1 })}>
                    +
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className="actions">
            <button type="button" className="button primary" disabled={busy || selected === 0} onClick={() => void add()}>
              Adicionar à lista ({selected})
            </button>
            {aiReady && (
              <button type="button" className="button" disabled={busy} onClick={() => void review()}>
                {reviewed ? 'Pedir outra revisão à IA' : 'Pedir à IA para rever'}
              </button>
            )}
          </div>
          {aiReady && <p className="muted hint">A revisão envia ao fornecedor de IA os nomes dos produtos, datas e quantidades. Só podem ser sugeridos produtos que já existem na app.</p>}
        </>
      )}
    </section>
  )
}
