import { useState, type FormEvent } from 'react'
import { useAppData } from '../appData'
import { useWrite } from '../useWrite'
import { EmojiPicker } from './EmojiPicker'

export function CategoriesSettings() {
  const { snapshot, mutate } = useAppData()
  const { busy, error, run } = useWrite()
  const [newName, setNewName] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [emojiId, setEmojiId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const add = (event: FormEvent) => {
    event.preventDefault()
    const name = newName.trim()
    if (!name) return
    void run(async () => {
      await mutate('POST', '/api/categories', { name })
      setNewName('')
    })
  }

  const rename = (event: FormEvent, id: string) => {
    event.preventDefault()
    const name = renameValue.trim()
    if (!name) return
    void run(async () => {
      await mutate('PATCH', `/api/categories/${id}`, { name })
      setRenamingId(null)
    })
  }

  const setEmoji = (id: string, emoji: string | null) =>
    void run(async () => {
      await mutate('PATCH', `/api/categories/${id}`, { emoji })
    })

  const remove = (id: string) =>
    void run(async () => {
      await mutate('DELETE', `/api/categories/${id}`)
      setDeletingId(null)
    })

  const idle = () => {
    setRenamingId(null)
    setEmojiId(null)
    setDeletingId(null)
  }

  return (
    <>
      <h2>Categorias</h2>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {snapshot.categories.length === 0 && <p className="empty">Ainda não tem categorias. Adicione a primeira abaixo.</p>}
      <ul className="rows">
        {snapshot.categories.map((category) => (
          <li key={category.id} className="row category-row">
            {renamingId === category.id ? (
              <form className="inline-form" onSubmit={(event) => rename(event, category.id)}>
                <label className="visually-hidden" htmlFor={`rename-cat-${category.id}`}>
                  Novo nome de {category.name}
                </label>
                <input id={`rename-cat-${category.id}`} value={renameValue} maxLength={40} onChange={(event) => setRenameValue(event.target.value)} />
                <button type="submit" className="button primary" disabled={busy}>
                  Guardar
                </button>
                <button type="button" className="button" onClick={idle}>
                  Cancelar
                </button>
              </form>
            ) : deletingId === category.id ? (
              <div className="confirm">
                <p>Apagar {category.name}? Os produtos ficam sem categoria.</p>
                <div className="actions">
                  <button type="button" className="button danger" disabled={busy} onClick={() => remove(category.id)}>
                    Confirmar apagar
                  </button>
                  <button type="button" className="button" onClick={idle}>
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <>
                <span className="row-name">
                  <span className="product-icon" aria-hidden="true">
                    {category.emoji ?? ''}
                  </span>
                  {category.name}
                </span>
                <div className="actions">
                  <button type="button" className="button" aria-label={`Ícone de ${category.name}`} onClick={() => { idle(); setEmojiId(emojiId === category.id ? null : category.id) }}>
                    Ícone
                  </button>
                  <button type="button" className="button" aria-label={`Renomear ${category.name}`} onClick={() => { idle(); setRenamingId(category.id); setRenameValue(category.name) }}>
                    Renomear
                  </button>
                  <button type="button" className="button" aria-label={`Apagar ${category.name}`} onClick={() => { idle(); setDeletingId(category.id) }}>
                    Apagar
                  </button>
                </div>
                {emojiId === category.id && <EmojiPicker value={category.emoji} onChange={(emoji) => setEmoji(category.id, emoji)} />}
              </>
            )}
          </li>
        ))}
      </ul>
      <form className="inline-form" onSubmit={add}>
        <label className="visually-hidden" htmlFor="new-category">
          Nome da categoria
        </label>
        <input id="new-category" value={newName} maxLength={40} placeholder="Nome da categoria" autoComplete="off" onChange={(event) => setNewName(event.target.value)} />
        <button type="submit" className="button primary" disabled={busy || !newName.trim()}>
          Adicionar categoria
        </button>
      </form>
    </>
  )
}
