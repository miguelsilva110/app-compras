export function LoginScreen() {
  return (
    <main className="login">
      <h1>Compras</h1>
      <p>Compare preços, prepare a lista e escolha a loja certa para cada produto.</p>
      <p className="muted">Entre com a sua conta Google para ver os seus dados em qualquer telemóvel.</p>
      <a className="button primary" href="/auth/google">
        Entrar com Google
      </a>
    </main>
  )
}
