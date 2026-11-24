import { useEffect, useState } from 'react'
import type { MonthSummary, SpendLine } from '../../shared/types'
import { formatEuro } from '../../shared/units'
import { OfflineError, UnauthorizedError, api } from '../api'
import { errorMessage } from '../format'

const monthName = new Intl.DateTimeFormat('pt-PT', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const monthLabel = (key: string) => monthName.format(new Date(`${key}-01T00:00:00Z`))

function Lines({ title, lines, total }: { title: string; lines: SpendLine[]; total: number }) {
  if (lines.length === 0) return null
  return (
    <>
      <h3>{title}</h3>
      <ul className="trip-items">
        {lines.map((line) => (
          <li key={line.name}>
            <span>
              {line.name} <span className="muted">{total > 0 ? `${Math.round((line.totalCents / total) * 100)}%` : ''}</span>
            </span>
            <span className="num">{formatEuro(line.totalCents)}</span>
          </li>
        ))}
      </ul>
    </>
  )
}

export function SpendingSummary({ onSignedOut }: { onSignedOut: () => void }) {
  const [months, setMonths] = useState<MonthSummary[] | null>(null)
  const [offline, setOffline] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [openMonth, setOpenMonth] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    api
      .get<{ months: MonthSummary[] }>('/api/purchases/summary')
      .then((result) => {
        if (cancelled) return
        setMonths(result.months)
        setOpenMonth(result.months[0]?.month ?? null)
      })
      .catch((e: unknown) => {
        if (cancelled) return
        if (e instanceof UnauthorizedError) onSignedOut()
        else if (e instanceof OfflineError) setOffline(true)
        else setError(errorMessage(e))
      })
    return () => {
      cancelled = true
    }
  }, [onSignedOut])

  return (
    <div className="spending-summary">
      {offline && <p className="notice">O resumo precisa de ligação.</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {months !== null && months.length === 0 && (
        <div className="empty-state">
          <p>
            <strong>Ainda não há gastos</strong>
          </p>
          <p className="muted">Depois de concluíres compras, vês aqui o total por mês, categoria e loja.</p>
        </div>
      )}
      <ul className="rows">
        {(months ?? []).map((m) => {
          const open = openMonth === m.month
          return (
            <li key={m.month} className="trip">
              <button type="button" className="trip-head" aria-expanded={open} onClick={() => setOpenMonth(open ? null : m.month)}>
                <span>{monthLabel(m.month)}</span>
                <span className="num">{formatEuro(m.totalCents)}</span>
              </button>
              {open && (
                <div>
                  <p className="muted">{`${m.tripCount} ${m.tripCount === 1 ? 'ida' : 'idas'} às compras${m.unpricedCount > 0 ? `, ${m.unpricedCount} itens sem preço fora do total` : ''}`}</p>
                  <Lines title="Por categoria" lines={m.byCategory} total={m.totalCents} />
                  <Lines title="Por loja" lines={m.byStore} total={m.totalCents} />
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
