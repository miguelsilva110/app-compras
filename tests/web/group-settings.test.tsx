import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Snapshot } from '../../src/shared/types'
import { AppDataProvider } from '../../src/web/appData'
import { GroupSettings } from '../../src/web/components/GroupSettings'
import { clearLocalSnapshot } from '../../src/web/localStore'

const empty: Snapshot = { stores: [], categories: [], products: [], offers: [], choices: [], listItems: [] }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

type Info = { role: 'owner' | 'member'; me: string; members: unknown[]; invites: unknown[] }
const owner = (): Info => ({
  role: 'owner',
  me: 'u1',
  members: [
    { userId: 'u1', name: 'Ana', email: 'ana@example.com', role: 'owner' },
    { userId: 'u2', name: 'Rui', email: 'rui@example.com', role: 'member' },
  ],
  invites: [{ id: 'i1', email: 'pendente@example.com', createdAt: '2026-11-24T10:00:00Z' }],
})

let info: Info
let respond: ((method: string, path: string) => Response | undefined) | null

function mockFetch() {
  const f = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const path = String(input)
    if (method === 'GET' && path === '/api/snapshot') return json(empty)
    if (method === 'GET' && path === '/api/group') return json(info)
    return respond?.(method, path) ?? json({ ok: true, keepsAccess: true })
  })
  vi.stubGlobal('fetch', f)
  return f
}

const writes = (f: ReturnType<typeof mockFetch>) =>
  f.mock.calls
    .filter(([, init]) => (init?.method ?? 'GET') !== 'GET')
    .map(([url, init]) => ({ method: init?.method, path: String(url), body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined }))

const renderIt = (onSignedOut = () => {}) =>
  render(
    <AppDataProvider snapshot={empty} reload={async () => {}} onSnapshot={() => {}} onUnauthorized={() => {}}>
      <GroupSettings onSignedOut={onSignedOut} />
    </AppDataProvider>,
  )

beforeEach(async () => {
  await clearLocalSnapshot()
  info = owner()
  respond = null
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('GroupSettings', () => {
  it('o dono vê membros, convites pendentes e pode convidar', async () => {
    const f = mockFetch()
    renderIt()
    expect(await screen.findByText('pendente@example.com')).toBeTruthy()
    expect(screen.getByText(/· dono/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Email a convidar'), { target: { value: ' Nova@Example.com ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Convidar' }))
    await waitFor(() => expect(writes(f)).toEqual([{ method: 'POST', path: '/api/group/invites', body: { email: 'Nova@Example.com' } }]))
  })

  it('mostra o erro do servidor ao convidar', async () => {
    mockFetch()
    respond = () => json({ error: 'Esta pessoa já tem um convite pendente.' }, 409)
    renderIt()
    fireEvent.change(await screen.findByLabelText('Email a convidar'), { target: { value: 'x@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Convidar' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Esta pessoa já tem um convite pendente.')
  })

  it('cancelar um convite e remover um membro (com confirmação)', async () => {
    const f = mockFetch()
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar convite de pendente@example.com' }))
    await waitFor(() => expect(writes(f)).toEqual([{ method: 'DELETE', path: '/api/group/invites/i1', body: undefined }]))

    fireEvent.click(screen.getByRole('button', { name: 'Remover Rui' }))
    expect(writes(f)).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar remover' }))
    await waitFor(() => expect(writes(f).at(-1)).toEqual({ method: 'DELETE', path: '/api/group/members/u2', body: undefined }))
  })

  it('um membro não vê convidar nem remover, e pode sair com confirmação', async () => {
    info = { ...owner(), role: 'member', me: 'u2' }
    const f = mockFetch()
    renderIt()
    await screen.findByText('pendente@example.com')
    expect(screen.queryByLabelText('Email a convidar')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Remover Rui' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Sair do grupo' }))
    expect(writes(f)).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar sair' }))
    await waitFor(() => expect(writes(f)).toEqual([{ method: 'POST', path: '/api/group/leave', body: {} }]))
  })

  it('sair sem acesso próprio termina a sessão', async () => {
    info = { ...owner(), role: 'member', me: 'u2' }
    mockFetch()
    respond = (method, path) => (path === '/api/group/leave' ? json({ ok: true, keepsAccess: false }) : undefined)
    const out = vi.fn()
    renderIt(out)
    fireEvent.click(await screen.findByRole('button', { name: 'Sair do grupo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar sair' }))
    await waitFor(() => expect(out).toHaveBeenCalled())
  })

  it('mostra convites recebidos e aceita', async () => {
    info = { ...owner(), invites: [], received: [{ id: 'r1', groupName: 'Casa', ownerName: 'Rui' }] } as Info
    const f = mockFetch()
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'Aceitar' }))
    await waitFor(() => expect(writes(f)).toContainEqual({ method: 'POST', path: '/api/group/invitations/r1/accept', body: {} }))
  })

  it('recusa um convite recebido', async () => {
    info = { ...owner(), invites: [], received: [{ id: 'r1', groupName: 'Casa', ownerName: 'Rui' }] } as Info
    const f = mockFetch()
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'Recusar' }))
    await waitFor(() => expect(writes(f)).toContainEqual({ method: 'DELETE', path: '/api/group/invitations/r1', body: undefined }))
  })
})
