import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LoginScreen } from '../../src/web/screens/LoginScreen'

const MESSAGES: Record<string, string> = {
  cancelado: 'O início de sessão foi cancelado. Tente outra vez.',
  nao_autorizado: 'Esta conta Google não tem acesso à aplicação.',
  email_nao_verificado: 'O email desta conta Google não está verificado.',
  estado_invalido: 'O pedido de início de sessão expirou ou é inválido. Tente outra vez.',
  falhou: 'Não foi possível iniciar sessão com a Google. Tente outra vez.',
}

beforeEach(() => {
  window.history.replaceState(null, '', '/')
})

afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
})

describe('LoginScreen: erros de início de sessão', () => {
  it('sem erro não mostra alerta', () => {
    render(<LoginScreen />)

    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('link', { name: 'Entrar com Google' })).toBeTruthy()
  })

  for (const [code, message] of Object.entries(MESSAGES)) {
    it(`login_error=${code} mostra a mensagem em português e limpa o endereço`, () => {
      window.history.replaceState(null, '', `/?login_error=${code}&outro=1`)

      render(<LoginScreen />)

      expect(screen.getByRole('alert').textContent).toBe(message)
      expect(window.location.search).toBe('?outro=1')
      expect(screen.getByRole('link', { name: 'Entrar com Google' })).toBeTruthy()
    })
  }

  it('ignora códigos desconhecidos, sem refletir o texto, e limpa o endereço', () => {
    window.history.replaceState(null, '', '/?login_error=%3Cb%3Ehack%3C%2Fb%3E')

    render(<LoginScreen />)

    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.body.textContent).not.toContain('hack')
    expect(window.location.search).toBe('')
  })
})
