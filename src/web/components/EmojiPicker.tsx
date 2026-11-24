import { useState } from 'react'
import { isSingleEmoji } from '../../shared/emoji'

const EMOJI = [
  '🥛', '🧀', '🧈', '🥚', '🍳', '🥩', '🍗', '🥓', '🐟', '🦐',
  '🍎', '🍌', '🍊', '🍇', '🍓', '🍐', '🍑', '🍍', '🥝', '🍋',
  '🥦', '🥕', '🥬', '🍅', '🥒', '🌽', '🥔', '🧅', '🧄', '🍄',
  '🍞', '🥐', '🍝', '🍚', '🥣', '🌾', '🥫', '🫘', '🥜', '🍯',
  '🥤', '🧃', '☕', '🍵', '🍷', '🍺', '💧', '🍫', '🍪', '🍦',
  '🧴', '🧻', '🧼', '🧽', '🧹', '🪥', '🐶', '🐱', '👶', '🛒',
]

type Props = {
  value: string | null
  onChange: (emoji: string | null) => void
  suggest?: () => Promise<string | null>
}

export function EmojiPicker({ value, onChange, suggest }: Props) {
  const [free, setFree] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const invalid = free !== '' && !isSingleEmoji(free)

  const typed = (text: string) => {
    setFree(text)
    if (isSingleEmoji(text)) {
      onChange(text)
      setFree('')
    }
  }

  const ask = async () => {
    if (!suggest) return
    setBusy(true)
    setNote(null)
    try {
      const emoji = await suggest()
      if (emoji) onChange(emoji)
      else setNote('Sem sugestão para este nome.')
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Não foi possível sugerir.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="emoji-picker">
      <p className="emoji-current">
        <span className="emoji-preview" aria-hidden="true">
          {value ?? '–'}
        </span>
        <span className="muted">{value ? 'Ícone escolhido' : 'Sem ícone'}</span>
      </p>
      <div className="emoji-grid" role="group" aria-label="Escolher emoji">
        {EMOJI.map((emoji) => (
          <button key={emoji} type="button" className="emoji-option" aria-label={`Emoji ${emoji}`} aria-pressed={value === emoji} onClick={() => onChange(emoji)}>
            {emoji}
          </button>
        ))}
      </div>
      <div className="actions">
        <label className="visually-hidden" htmlFor="emoji-free">
          Outro emoji
        </label>
        <input id="emoji-free" value={free} placeholder="Outro emoji" autoComplete="off" onChange={(event) => typed(event.target.value)} />
        <button type="button" className="button" onClick={() => onChange(null)}>
          Sem ícone
        </button>
        {suggest && (
          <button type="button" className="button" disabled={busy} onClick={() => void ask()}>
            Sugerir
          </button>
        )}
      </div>
      {invalid && (
        <p className="error" role="alert">
          Escreva um único emoji.
        </p>
      )}
      {note && <p className="muted">{note}</p>}
    </div>
  )
}
