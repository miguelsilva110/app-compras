import { useEffect, useState, type CSSProperties, type FormEvent } from 'react'
import { UnauthorizedError, api } from '../api'
import { useAppData } from '../appData'
import { AiSettings } from '../components/AiSettings'
import { CategoriesSettings } from '../components/CategoriesSettings'
import { GroupSettings } from '../components/GroupSettings'
import { StoreDiscount } from '../components/StoreDiscount'
import { storeColor } from '../storeColor'

type Props = { onSignedOut: () => void }

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Ocorreu um erro. Tente novamente.'
}

export function SettingsScreen({ onSignedOut }: Props) {
  const { snapshot, mutate, setCurrentStoreId } = useAppData()
  const [email, setEmail] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    api
      .get<{ email: string }>('/api/me')
      .then((me) => {
        if (!cancelled) setEmail(me.email)
      })
      .catch((e: unknown) => {
        if (e instanceof UnauthorizedError && !cancelled) onSignedOut()
      })
    return () => {
      cancelled = true
    }
  }, [onSignedOut])

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (e) {
      if (!(e instanceof UnauthorizedError)) setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const addStore = (event: FormEvent) => {
    event.preventDefault()
    const name = newName.trim()
    if (!name) return
    void run(async () => {
      await mutate('POST', '/api/stores', { name })
      setNewName('')
    })
  }

  const renameStore = (event: FormEvent, id: string) => {
    event.preventDefault()
    const name = renameValue.trim()
    if (!name) return
    void run(async () => {
      await mutate('PATCH', `/api/stores/${id}`, { name })
      setRenamingId(null)
    })
  }

  const deleteStore = (id: string) =>
    run(async () => {
      await mutate('DELETE', `/api/stores/${id}`)
      setDeletingId(null)
    })

  const signOut = () =>
    run(async () => {
      try {
        await api.send('POST', '/auth/logout')
      } catch (e) {
        if (!(e instanceof UnauthorizedError)) throw e
      }
      setCurrentStoreId(null)
      onSignedOut()
    })

  return (
    <section className="screen">
      <h1>Definições</h1>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <h2>Lojas</h2>
      {snapshot.stores.length === 0 && <p className="empty">Ainda não tem lojas. Adicione a primeira abaixo.</p>}
      <ul className="rows">
        {snapshot.stores.map((store) => (
          <li
            key={store.id}
            className="row store-row"
            style={{ '--store': `var(--store-${storeColor(store.id).index})` } as CSSProperties}
          >
            {renamingId === store.id ? (
              <form className="inline-form" onSubmit={(event) => renameStore(event, store.id)}>
                <label className="visually-hidden" htmlFor={`rename-${store.id}`}>
                  Novo nome de {store.name}
                </label>
                <input
                  id={`rename-${store.id}`}
                  value={renameValue}
                  maxLength={80}
                  onChange={(event) => setRenameValue(event.target.value)}
                />
                <button type="submit" className="button sm primary" disabled={busy}>
                  Guardar
                </button>
                <button type="button" className="button sm" onClick={() => setRenamingId(null)}>
                  Cancelar
                </button>
              </form>
            ) : deletingId === store.id ? (
              <div className="confirm">
                <p>Apagar {store.name}? Isto remove também as ofertas desta loja.</p>
                <div className="actions">
                  <button
                    type="button"
                    className="button sm danger"
                    disabled={busy}
                    onClick={() => void deleteStore(store.id)}
                  >
                    Confirmar apagar
                  </button>
                  <button type="button" className="button sm" onClick={() => setDeletingId(null)}>
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <>
                <span className="row-name">{store.name}</span>
                <div className="actions">
                  <button
                    type="button"
                    className="button sm"
                    aria-label={`Renomear ${store.name}`}
                    onClick={() => {
                      setDeletingId(null)
                      setRenamingId(store.id)
                      setRenameValue(store.name)
                    }}
                  >
                    Renomear
                  </button>
                  <button
                    type="button"
                    className="button sm"
                    aria-label={`Apagar ${store.name}`}
                    onClick={() => {
                      setRenamingId(null)
                      setDeletingId(store.id)
                    }}
                  >
                    Apagar
                  </button>
                </div>
                <StoreDiscount store={store} />
              </>
            )}
          </li>
        ))}
      </ul>

      <form className="inline-form" onSubmit={addStore}>
        <label className="visually-hidden" htmlFor="new-store">
          Nome da loja
        </label>
        <input
          id="new-store"
          value={newName}
          maxLength={80}
          placeholder="Nome da loja"
          autoComplete="off"
          onChange={(event) => setNewName(event.target.value)}
        />
        <button type="submit" className="button sm primary" disabled={busy || !newName.trim()}>
          Adicionar loja
        </button>
      </form>

      <GroupSettings onSignedOut={onSignedOut} />

      <CategoriesSettings />

      <AiSettings onSignedOut={onSignedOut} />

      <h2>Conta</h2>
      {email && (
        <p>
          Sessão iniciada como <strong>{email}</strong>
        </p>
      )}
      <button type="button" className="button sm" disabled={busy} onClick={() => void signOut()}>
        Sair
      </button>
    </section>
  )
}
