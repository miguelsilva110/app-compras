import { api } from '../api'
import { useAppData } from '../appData'
import { useAiReady } from '../useAiReady'
import { EmojiPicker } from './EmojiPicker'

type Props = {
  name: string
  categoryId: string | null
  emoji: string | null
  onCategory: (id: string | null) => void
  onEmoji: (emoji: string | null) => void
  idPrefix: string
}

export function ProductFields({ name, categoryId, emoji, onCategory, onEmoji, idPrefix }: Props) {
  const { snapshot } = useAppData()
  const aiReady = useAiReady()
  const canSuggest = aiReady && name.trim() !== ''
  const suggest = canSuggest
    ? async () => (await api.send<{ emoji: string | null }>('POST', '/api/ai/emoji', { name: name.trim() })).emoji
    : undefined

  return (
    <>
      <div className="field">
        <label htmlFor={`${idPrefix}-category`}>Categoria</label>
        <select id={`${idPrefix}-category`} value={categoryId ?? ''} onChange={(event) => onCategory(event.target.value || null)}>
          <option value="">Sem categoria</option>
          {snapshot.categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <span className="field-label">Ícone</span>
        <EmojiPicker value={emoji} onChange={onEmoji} suggest={suggest} />
      </div>
    </>
  )
}
