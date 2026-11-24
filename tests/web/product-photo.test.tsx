import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Offer, Product, Snapshot } from '../../src/shared/types'
import { AppDataProvider } from '../../src/web/appData'
import { OfferForm } from '../../src/web/components/OfferForm'
import { PhotoField } from '../../src/web/components/PhotoField'
import { ProductIcon, photoUrl } from '../../src/web/components/ProductIcon'
import { clearLocalSnapshot } from '../../src/web/localStore'

vi.mock('../../src/web/photo', () => ({
  THUMBNAIL_SIDE: 256,
  photoToBase64: vi.fn(async (_file: File, side?: number) => ({ mime: 'image/jpeg', data: side === 256 ? 'THUMB' : 'FULL' })),
}))

const plain: Product = { id: 'p1', name: 'Arroz', kind: 'weight', categoryId: 'c1', emoji: '🍚' }
const withPhoto: Product = { ...plain, photoVersion: '2026-11-24T10:00:00.000Z' }

const offer: Offer = {
  id: 'o1', productId: 'p1', storeId: 's1', brand: 'Cigala', packQty: 1, packUnit: 'kg', priceMode: 'pack', priceCents: 129, pricePerBaseCents: 129,
  nutrition: null, quality: 4, notes: '', updatedAt: '2026-11-01T10:00:00.000Z', previousPriceCents: null, priceChangedAt: null,
}

const snapshotWith = (product: Product): Snapshot => ({
  stores: [{ id: 's1', name: 'Lidl' }],
  categories: [{ id: 'c1', name: 'Cereais', emoji: '🌾' }],
  products: [product],
  offers: [offer],
  choices: [],
  listItems: [],
})

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function mockFetch(snapshot: Snapshot) {
  const f = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const path = String(input)
    if (method === 'GET' && path === '/api/snapshot') return json(snapshot)
    if (path === '/api/ai/extract') return json({})
    if (path === '/api/offers/o1') return json(offer)
    return json({ ok: true })
  })
  vi.stubGlobal('fetch', f)
  return f
}

const writes = (f: ReturnType<typeof mockFetch>) =>
  f.mock.calls
    .filter(([, init]) => (init?.method ?? 'GET') !== 'GET')
    .map(([url, init]) => ({ method: init?.method, path: String(url), body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined }))

const provide = (snapshot: Snapshot, ui: React.ReactNode) =>
  render(
    <AppDataProvider snapshot={snapshot} reload={async () => {}} onSnapshot={() => {}} onUnauthorized={() => {}}>
      {ui}
    </AppDataProvider>,
  )

const file = () => new File(['x'], 'foto.jpg', { type: 'image/jpeg' })

beforeEach(async () => {
  await clearLocalSnapshot()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('foto do produto', () => {
  it('ProductIcon mostra a foto com a versão no endereço; sem foto, o emoji do produto', () => {
    expect(photoUrl(withPhoto)).toBe('/api/products/p1/photo?v=2026-11-24T10%3A00%3A00.000Z')
    expect(photoUrl(plain)).toBeNull()
    const { container, rerender } = provide(snapshotWith(withPhoto), <ProductIcon product={withPhoto} />)
    expect(container.querySelector('img')?.getAttribute('src')).toBe(photoUrl(withPhoto))
    rerender(
      <AppDataProvider snapshot={snapshotWith(plain)} reload={async () => {}} onSnapshot={() => {}} onUnauthorized={() => {}}>
        <ProductIcon product={plain} />
      </AppDataProvider>,
    )
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toBe('🍚')
  })

  it('escolher um ficheiro envia a miniatura em PUT', async () => {
    const f = mockFetch(snapshotWith(plain))
    provide(snapshotWith(plain), <PhotoField product={plain} />)
    fireEvent.change(screen.getByLabelText('Tirar ou escolher foto'), { target: { files: [file()] } })
    await waitFor(() => expect(writes(f)).toEqual([{ method: 'PUT', path: '/api/products/p1/photo', body: { mime: 'image/jpeg', data: 'THUMB' } }]))
  })

  it('"Remover foto" só aparece com foto e envia DELETE', async () => {
    const f = mockFetch(snapshotWith(withPhoto))
    const { unmount } = provide(snapshotWith(plain), <PhotoField product={plain} />)
    expect(screen.queryByRole('button', { name: 'Remover foto' })).toBeNull()
    unmount()
    provide(snapshotWith(withPhoto), <PhotoField product={withPhoto} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remover foto' }))
    await waitFor(() => expect(writes(f)).toEqual([{ method: 'DELETE', path: '/api/products/p1/photo', body: undefined }]))
  })

  it('na leitura por IA, "Usar também como foto do produto" grava a foto depois de guardar a oferta', async () => {
    const f = mockFetch(snapshotWith(plain))
    provide(snapshotWith(plain), <OfferForm product={plain} offer={offer} onSaved={() => {}} onCancel={() => {}} />)
    expect(screen.queryByLabelText('Usar também como foto do produto')).toBeNull()

    fireEvent.change(screen.getByLabelText('Preencher com foto (IA)'), { target: { files: [file()] } })
    const box = await screen.findByLabelText('Usar também como foto do produto')
    fireEvent.click(box)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    await waitFor(() => expect(writes(f).map((w) => `${w.method} ${w.path}`)).toEqual(['POST /api/ai/extract', 'PATCH /api/offers/o1', 'PUT /api/products/p1/photo']))
    expect(writes(f)[2]?.body).toEqual({ mime: 'image/jpeg', data: 'THUMB' })
  })

  it('se o produto já tem foto, a opção não aparece', async () => {
    mockFetch(snapshotWith(withPhoto))
    provide(snapshotWith(withPhoto), <OfferForm product={withPhoto} offer={offer} onSaved={() => {}} onCancel={() => {}} />)
    fireEvent.change(screen.getByLabelText('Preencher com foto (IA)'), { target: { files: [file()] } })
    await screen.findByText(/não encontrou dados|Campos preenchidos/)
    expect(screen.queryByLabelText('Usar também como foto do produto')).toBeNull()
  })
})
