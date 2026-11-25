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
      <p className="login-brand">
        <span className="login-mark" aria-hidden="true">€</span>
        Preço Certo
      </p>
      <h1 className="login-title">Compra onde compensa.</h1>
      <p className="login-lead">Compara preços por kg e litro, prepara a lista e vê a loja certa para cada produto.</p>

      <div className="login-tag" aria-hidden="true">
        <span className="login-tag-name">Leite meio-gordo</span>
        <span className="login-tag-price">
          <span className="num">0,75</span> €/L
        </span>
        <span className="login-tag-badge">Mais barata</span>
      </div>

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
