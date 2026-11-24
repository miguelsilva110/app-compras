import { useEffect, useState } from 'react'

const LOGIN_ERRORS: Record<string, string> = {
  cancelado: 'O início de sessão foi cancelado. Tente outra vez.',
  nao_autorizado: 'Esta conta Google não tem acesso à aplicação.',
  email_nao_verificado: 'O email desta conta Google não está verificado.',
  estado_invalido: 'O pedido de início de sessão expirou ou é inválido. Tente outra vez.',
  falhou: 'Não foi possível iniciar sessão com a Google. Tente outra vez.',
}

const PARAM = 'login_error'

function readLoginError(): string | null {
  const code = new URLSearchParams(window.location.search).get(PARAM)
  return code !== null && Object.hasOwn(LOGIN_ERRORS, code) ? (LOGIN_ERRORS[code] ?? null) : null
}

export function LoginScreen() {
  const [error] = useState(readLoginError)

  useEffect(() => {
    const url = new URL(window.location.href)
    if (!url.searchParams.has(PARAM)) return
    url.searchParams.delete(PARAM)
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }, [])

  return (
    <main className="login">
      <h1 className="login-title">Compras</h1>
      <p className="login-lead">Compare preços, prepare a lista e escolha a loja certa para cada produto.</p>
      <p className="muted">Entre com a sua conta Google para ver os seus dados em qualquer telemóvel.</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <a className="button primary" href="/auth/google">
        Entrar com Google
      </a>
    </main>
  )
}
