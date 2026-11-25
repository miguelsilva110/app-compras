import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { UnauthorizedError, api } from '../api'
import { useAppData } from '../appData'
import { errorMessage } from '../format'
import { useWrite } from '../useWrite'

type Member = { userId: string; name: string; email: string; role: 'owner' | 'member' }
type Invite = { id: string; email: string; createdAt: string }
type Received = { id: string; groupName: string; ownerName: string }
type GroupInfo = { group?: { id: string; name: string }; role: 'owner' | 'member'; me: string; members: Member[]; invites: Invite[]; received?: Received[] }

type Props = { onSignedOut: () => void }

export function GroupSettings({ onSignedOut }: Props) {
  const { reload } = useAppData()
  const { busy, error, run } = useWrite()
  const [info, setInfo] = useState<GroupInfo | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [removing, setRemoving] = useState<string | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [groupName, setGroupName] = useState('')

  const load = useCallback(async () => {
    try {
      setInfo(await api.get<GroupInfo>('/api/group'))
      setLoadError(null)
    } catch (e) {
      if (e instanceof UnauthorizedError) onSignedOut()
      else setLoadError(errorMessage(e))
    }
  }, [onSignedOut])

  useEffect(() => {
    void load()
  }, [load])

  const send = (method: string, path: string, body?: unknown) => async () => {
    try {
      await api.send(method, path, body)
    } catch (e) {
      if (e instanceof UnauthorizedError) onSignedOut()
      throw e
    }
    await load()
  }

  const invite = (event: FormEvent) => {
    event.preventDefault()
    const value = email.trim()
    if (!value) return
    void run(async () => {
      await send('POST', '/api/group/invites', { email: value })()
      setEmail('')
    })
  }

  const rename = (event: FormEvent) => {
    event.preventDefault()
    const value = groupName.trim()
    if (!value) return
    void run(async () => {
      await send('PATCH', '/api/group', { name: value })()
      setRenaming(false)
    })
  }

  const leave = () =>
    void run(async () => {
      const result = await api.send<{ keepsAccess: boolean }>('POST', '/api/group/leave', {})
      if (!result.keepsAccess) {
        onSignedOut()
        return
      }
      setLeaving(false)
      await reload()
      await load()
    })

  if (loadError) {
    return (
      <>
        <h2>Grupo</h2>
        <p className="muted">{loadError}</p>
      </>
    )
  }
  if (!info) return null
  const owner = info.role === 'owner'
  const received = info.received ?? []

  return (
    <>
      <h2>{info.group?.name ? `Grupo: ${info.group.name}` : 'Grupo'}</h2>
      {owner &&
        (renaming ? (
          <form className="inline-form" onSubmit={rename}>
            <label className="visually-hidden" htmlFor="group-name">
              Nome do grupo
            </label>
            <input id="group-name" value={groupName} maxLength={60} placeholder="Ex.: Casa" autoComplete="off" onChange={(event) => setGroupName(event.target.value)} />
            <button type="submit" className="button sm primary" disabled={busy || !groupName.trim()}>
              Guardar
            </button>
            <button type="button" className="button sm" onClick={() => setRenaming(false)}>
              Cancelar
            </button>
          </form>
        ) : (
          <button
            type="button"
            className="button sm"
            onClick={() => {
              setGroupName(info.group?.name ?? '')
              setRenaming(true)
            }}
          >
            Dar nome ao grupo
          </button>
        ))}
      {received.length > 0 && (
        <ul className="rows">
          {received.map((item) => (
            <li key={item.id} className="row">
              <span className="row-name">
                {item.ownerName} convidou-te para o grupo. <span className="muted">Se aceitares, passas a ver os dados dele em vez dos teus (ficam guardados, e podes sair do grupo).</span>
              </span>
              <div className="actions">
                <button
                  type="button"
                  className="button primary"
                  disabled={busy}
                  onClick={() => void run(async () => { await send('POST', `/api/group/invitations/${item.id}/accept`, {})(); await reload() })}
                >
                  Aceitar
                </button>
                <button type="button" className="button" disabled={busy} onClick={() => void run(send('DELETE', `/api/group/invitations/${item.id}`))}>
                  Recusar
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="muted">Quem está no grupo vê e edita os mesmos produtos, lojas e lista.</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <ul className="rows">
        {info.members.map((member) => (
          <li key={member.userId} className="row">
            {removing === member.userId ? (
              <div className="confirm">
                <p>Remover {member.name}? Perde o acesso à app, a menos que tenha acesso próprio.</p>
                <div className="actions">
                  <button
                    type="button"
                    className="button danger"
                    disabled={busy}
                    onClick={() => void run(async () => { await send('DELETE', `/api/group/members/${member.userId}`)(); setRemoving(null) })}
                  >
                    Confirmar remover
                  </button>
                  <button type="button" className="button" onClick={() => setRemoving(null)}>
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <>
                <span className="row-name">
                  {member.name} <span className="muted">{member.email}</span>
                  {member.role === 'owner' && <span className="muted"> · dono</span>}
                  {member.userId === info.me && <span className="muted"> · tu</span>}
                </span>
                {owner && member.role === 'member' && (
                  <button type="button" className="button" aria-label={`Remover ${member.name}`} onClick={() => setRemoving(member.userId)}>
                    Remover
                  </button>
                )}
              </>
            )}
          </li>
        ))}
        {info.invites.map((invite) => (
          <li key={invite.id} className="row">
            <span className="row-name">
              {invite.email} <span className="muted">convite pendente</span>
            </span>
            {owner && (
              <button
                type="button"
                className="button"
                aria-label={`Cancelar convite de ${invite.email}`}
                disabled={busy}
                onClick={() => void run(send('DELETE', `/api/group/invites/${invite.id}`))}
              >
                Cancelar
              </button>
            )}
          </li>
        ))}
      </ul>

      {owner ? (
        <>
          <form className="inline-form" onSubmit={invite}>
            <label className="visually-hidden" htmlFor="invite-email">
              Email a convidar
            </label>
            <input
              id="invite-email"
              type="email"
              inputMode="email"
              autoComplete="off"
              value={email}
              placeholder="Email da pessoa"
              onChange={(event) => setEmail(event.target.value)}
            />
            <button type="submit" className="button primary" disabled={busy || !email.trim()}>
              Convidar
            </button>
          </form>
          <p className="muted hint">
            A app não envia emails: avisa a pessoa tu. Ela entra com a conta Google desse email e vê o convite em Definições. Ao aceitar, passa a ver este grupo, em vez do dela (que fica guardado). Tem de estar como utilizador de teste na consola Google.
          </p>
        </>
      ) : leaving ? (
        <div className="confirm">
          <p>Sair do grupo? Voltas a ver os teus próprios dados, se tiveres acesso próprio. Senão, perdes o acesso.</p>
          <div className="actions">
            <button type="button" className="button danger" disabled={busy} onClick={leave}>
              Confirmar sair
            </button>
            <button type="button" className="button" onClick={() => setLeaving(false)}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="button" onClick={() => setLeaving(true)}>
          Sair do grupo
        </button>
      )}
    </>
  )
}
