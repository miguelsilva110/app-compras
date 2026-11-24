import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BarcodeField } from '../../src/web/components/BarcodeField'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const open = () => {
  fireEvent.click(screen.getByText('Código de barras (opcional)'))
}

describe('BarcodeField', () => {
  it('procura o código e devolve o produto', async () => {
    const product = { found: true, name: 'Leite', brand: 'Mimosa', packQty: 1, packUnit: 'l', nutrition: null }
    const f = vi.fn(async (_u: RequestInfo | URL) => json(product))
    vi.stubGlobal('fetch', f)
    const onFound = vi.fn()
    render(<BarcodeField onFound={onFound} />)
    open()
    fireEvent.change(screen.getByLabelText('Código'), { target: { value: '56 01234567890' } })
    fireEvent.click(screen.getByRole('button', { name: 'Procurar' }))
    await waitFor(() => expect(onFound).toHaveBeenCalledWith(product))
    expect(String(f.mock.calls[0]![0])).toBe('/api/barcode/5601234567890')
    expect((await screen.findByRole('status')).textContent).toContain('Open Food Facts')
  })

  it('código desconhecido avisa e mantém o formulário', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ found: false })))
    const onFound = vi.fn()
    render(<BarcodeField onFound={onFound} />)
    open()
    fireEvent.change(screen.getByLabelText('Código'), { target: { value: '5601234567890' } })
    fireEvent.click(screen.getByRole('button', { name: 'Procurar' }))
    expect((await screen.findByRole('status')).textContent).toContain('não encontrado')
    expect(onFound).not.toHaveBeenCalled()
  })

  it('erro do serviço mostra a mensagem', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'O Open Food Facts não respondeu.' }, 502)))
    render(<BarcodeField onFound={() => {}} />)
    open()
    fireEvent.change(screen.getByLabelText('Código'), { target: { value: '5601234567890' } })
    fireEvent.click(screen.getByRole('button', { name: 'Procurar' }))
    expect((await screen.findByRole('alert')).textContent).toContain('não respondeu')
  })

  it('sem código o botão Procurar está desativado', () => {
    render(<BarcodeField onFound={() => {}} />)
    open()
    expect((screen.getByRole('button', { name: 'Procurar' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
