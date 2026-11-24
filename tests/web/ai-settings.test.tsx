import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AiSettings } from '../../src/web/components/AiSettings'

const state = { available: true, provider: null, model: null, hasKey: false, defaults: { gemini: 'g-model', anthropic: 'a-model', openai: 'o-model' } }

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AiSettings', () => {
  it('guarda fornecedor, modelo por omissão e chave', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'PUT' ? Response.json({ ok: true }) : Response.json(state),
    )
    vi.stubGlobal('fetch', fetchMock)
    render(<AiSettings onSignedOut={() => {}} />)

    const save = await screen.findByRole('button', { name: 'Guardar' })
    expect((save as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Fornecedor'), { target: { value: 'openai' } })
    expect((screen.getByLabelText('Modelo') as HTMLSelectElement).value).toBe('o-model')
    fireEvent.change(screen.getByLabelText('Chave da API'), { target: { value: 'sk-123456789' } })
    fireEvent.click(save)

    await waitFor(() => expect(screen.getByText('IA guardada')).toBeTruthy())
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
    expect(JSON.parse(String(put?.[1]?.body))).toEqual({ provider: 'openai', model: 'o-model', apiKey: 'sk-123456789' })
  })

  it('avisa quando o servidor não tem AI_KEY_SECRET', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...state, available: false })))
    render(<AiSettings onSignedOut={() => {}} />)
    expect(await screen.findByText(/Falta definir AI_KEY_SECRET/)).toBeTruthy()
  })
})
