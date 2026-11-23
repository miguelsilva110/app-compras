import { Hono } from 'hono'
import { authRoutes, exchangeGoogleCode, requireUser } from './auth'
import type { AppBindings, ExchangeGoogleCode } from './auth'

export type AppDeps = { exchangeGoogleCode?: ExchangeGoogleCode }

export function createApp(deps: AppDeps = {}) {
  const app = new Hono<AppBindings>()

  app.route('/', authRoutes({ exchangeGoogleCode: deps.exchangeGoogleCode ?? exchangeGoogleCode }))

  app.get('/api/health', (c) => c.json({ ok: true }))

  app.use('/api/*', requireUser)
  app.get('/api/me', (c) => c.json(c.get('user')))

  app.notFound((c) => c.json({ error: 'Não encontrado' }, 404))

  return app
}

const app = createApp()

export default app
