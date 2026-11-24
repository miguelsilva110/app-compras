import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Snapshot } from '../../src/shared/types'
import { AppDataProvider } from '../../src/web/appData'
import { DiscountScenarios } from '../../src/web/components/DiscountScenarios'
import { StoreDiscount, discountSummary } from '../../src/web/components/StoreDiscount'
import { clearLocalSnapshot } from '../../src/web/localStore'

const empty: Snapshot = { stores: [], categories: [], products: [], offers: [], choices: [], listItems: [] }
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const wrap = (node: React.ReactNode) =>
  render(
    <AppDataProvider snapshot={empty} reload={async () => {}} onSnapshot={() => {}} onUnauthorized={() => {}}>
      {node}
    </AppDataProvider>,
  )

describe('desconto da loja (interface)', () => {
  it('resume o desconto', () => {
    expect(discountSummary({ id: 's', name: 'C', discount: { percent: 15, until: '2026-12-31', note: 'cartão' } })).toBe('−15% até 31/12/2026 · cartão')
    expect(discountSummary({ id: 's', name: 'C' })).toBeNull()
  })

  it('grava o desconto com PUT e recusa percentagens inválidas', async () => {
    await clearLocalSnapshot()
    const f = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => ((init?.method ?? 'GET') === 'GET' ? json(empty) : json({ ok: true })))
    vi.stubGlobal('fetch', f)
    wrap(<StoreDiscount store={{ id: 's1', name: 'Continente' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Desconto de Continente' }))
    fireEvent.change(screen.getByLabelText('Desconto em toda a compra (%)'), { target: { value: '150' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar desconto' }))
    expect((await screen.findByRole('alert')).textContent).toContain('entre 1 e 90')

    fireEvent.change(screen.getByLabelText('Desconto em toda a compra (%)'), { target: { value: '15' } })
    fireEvent.change(screen.getByLabelText('Nota (cartão, cupão…)'), { target: { value: 'cartão' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar desconto' }))
    await waitFor(() => {
      const call = f.mock.calls.find(([u, i]) => String(u) === '/api/stores/s1/discount' && i?.method === 'PUT')
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ percent: 15, until: null, note: 'cartão' })
    })
  })

  it('mostra se compensa ou não', () => {
    const base = { store: { id: 's', name: 'Continente' }, percent: 15, until: null, note: '', covered: 2, missing: 1, allInStoreCents: 3500, splitCents: 3700 }
    render(<DiscountScenarios scenarios={[{ ...base, savingCents: 200 }]} />)
    expect(screen.getByText(/Compensa: poupas/)).toBeTruthy()
    expect(screen.getByText(/1 sem oferta/)).toBeTruthy()
    cleanup()
    render(<DiscountScenarios scenarios={[{ ...base, allInStoreCents: 3800, savingCents: -100 }]} />)
    expect(screen.getByText(/Não compensa/)).toBeTruthy()
  })
})
