import { useState, type MouseEvent } from 'react'

type Props = {
  label: string
  describedBy: string
  pressed: boolean
  busy: boolean
  onChoose: () => void
  onEdit: (event: MouseEvent<HTMLButtonElement>) => void
  onDelete: () => Promise<boolean>
}

export function OfferActions({ label, describedBy, pressed, busy, onChoose, onEdit, onDelete }: Props) {
  const [confirming, setConfirming] = useState(false)

  if (confirming) {
    return (
      <div className="confirm">
        <p>Apagar a oferta de {label}?</p>
        <div className="actions">
          <button type="button" className="button danger" disabled={busy} onClick={() => void onDelete()}>
            Confirmar apagar
          </button>
          <button type="button" className="button" autoFocus onClick={() => setConfirming(false)}>
            Cancelar
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="actions">
      <button
        type="button"
        className={`button${pressed ? ' primary' : ''}`}
        aria-pressed={pressed}
        aria-describedby={describedBy}
        disabled={busy}
        onClick={onChoose}
      >
        {pressed && <span aria-hidden="true">✓ </span>}Escolher esta
      </button>
      <button type="button" className="button" aria-label={`Editar oferta ${label}`} onClick={onEdit}>
        Editar
      </button>
      <button type="button" className="button" aria-label={`Apagar oferta ${label}`} onClick={() => setConfirming(true)}>
        Apagar
      </button>
    </div>
  )
}
