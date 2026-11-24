import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Snapshot } from '../../src/shared/types'
import { AppDataProvider } from '../../src/web/appData'
import { CategoriesSettings } from '../../src/web/components/CategoriesSettings'
import { clearLocalSnapshot } from '../../src/web/localStore'

const base: Snapshot = {
  stores: [],
  categories: [{ id: 'c1', name: 'Laticínios', emoji: '🥛' }],
  products: [],
  offers: [],
  choices: [],
  listItems: [],
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
let server: Snapshot
let failWith: Response | null

function mockFetch() {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const path = String(input)
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    if (method === 'GET' && path === '/api/snapshot') return json(server)
    if (failWith) return failWith
    if (method === 'POST' && path === '/api/categories') server.categories = [...server.categories, { id: 'c2', name: body.name, emoji: null }]
    if (method === 'PATCH') server.categories = server.categories.map((c) => (c.id === path.split('/')[3] ? { ...c, ...body } : c))
    if (method === 'DELETE') server.categories = server.categories.filter((c) => c.id !== path.split('/')[3])
    return json({ ok: true })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const writes = (f: ReturnType<typeof mockFetch>) =>
  f.mock.calls
    .filter(([, init]) => (init?.method ?? 'GET') !== 'GET')
    .map(([url, init]) => ({ method: init?.method, path: String(url), body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined }))

function renderIt() {
  function Harness() {
    const [snapshot, setSnapshot] = useState(server)
    return (
      <AppDataProvider snapshot={snapshot} reload={async () => {}} onSnapshot={setSnapshot} onUnauthorized={() => {}}>
        <CategoriesSettings />
      </AppDataProvider>
    )
  }
  render(<Harness />)
}

beforeEach(async () => {
  await clearLocalSnapshot()
  server = structuredClone(base)
  failWith = null
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('CategoriesSettings', () => {
  it('cria uma categoria', async () => {
    const f = mockFetch()
    renderIt()
    fireEvent.change(screen.getByLabelText('Nome da categoria'), { target: { value: 'Congelados' } })
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar categoria' }))
    await screen.findByText('Congelados')
    expect(writes(f)).toEqual([{ method: 'POST', path: '/api/categories', body: { name: 'Congelados' } }])
  })

  it('renomeia', async () => {
    const f = mockFetch()
    renderIt()
    fireEvent.click(screen.getByRole('button', { name: 'Renomear Laticínios' }))
    fireEvent.change(screen.getByLabelText('Novo nome de Laticínios'), { target: { value: 'Lacticínios' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await screen.findByText('Lacticínios')
    expect(writes(f)).toEqual([{ method: 'PATCH', path: '/api/categories/c1', body: { name: 'Lacticínios' } }])
  })

  it('mostra o erro 409 de nome repetido', async () => {
    mockFetch()
    failWith = json({ error: 'Já existe uma categoria com esse nome.' }, 409)
    renderIt()
    fireEvent.change(screen.getByLabelText('Nome da categoria'), { target: { value: 'Laticinios' } })
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar categoria' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Já existe uma categoria com esse nome.')
  })

  it('apagar pede confirmação', async () => {
    const f = mockFetch()
    renderIt()
    fireEvent.click(screen.getByRole('button', { name: 'Apagar Laticínios' }))
    expect(writes(f)).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar apagar' }))
    await waitFor(() => expect(writes(f)).toEqual([{ method: 'DELETE', path: '/api/categories/c1', body: undefined }]))
  })

  it('escolher um emoji envia só o emoji', async () => {
    const f = mockFetch()
    renderIt()
    fireEvent.click(screen.getByRole('button', { name: 'Ícone de Laticínios' }))
    fireEvent.click(screen.getByRole('button', { name: 'Emoji 🧀' }))
    await waitFor(() => expect(writes(f)).toEqual([{ method: 'PATCH', path: '/api/categories/c1', body: { emoji: '🧀' } }]))
  })
})
