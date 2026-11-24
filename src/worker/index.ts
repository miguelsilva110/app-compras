import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { authRoutes, exchangeGoogleCode, requireUser } from './auth'
import type { AppBindings, ExchangeGoogleCode } from './auth'
import { aiRoutes } from './routes/ai'
import { barcodeRoutes } from './routes/barcode'
import { groupRoutes } from './routes/group'
import { categoriesRoutes } from './routes/categories'
import { choicesRoutes } from './routes/choices'
import { requireJsonBody } from './routes/http'
import { listRoutes } from './routes/list'
import { offersRoutes } from './routes/offers'
import { photosRoutes } from './routes/photos'
import { productsRoutes } from './routes/products'
import { purchasesRoutes } from './routes/purchases'
import { snapshotRoutes } from './routes/snapshot'
import { suggestionsRoutes } from './routes/suggestions'
import { storesRoutes } from './routes/stores'

export type AppDeps = { exchangeGoogleCode?: ExchangeGoogleCode; aiFetch?: typeof fetch; barcodeFetch?: typeof fetch }

export function createApp(deps: AppDeps = {}) {
  const app = new Hono<AppBindings>()

  app.route('/', authRoutes({ exchangeGoogleCode: deps.exchangeGoogleCode ?? exchangeGoogleCode }))

  app.get('/api/health', (c) => c.json({ ok: true }))

  app.use('/api/*', requireUser)
  app.use('/api/*', requireJsonBody)
  app.get('/api/me', (c) => c.json(c.get('user')))

  app.route('/api/snapshot', snapshotRoutes())
  app.route('/api/stores', storesRoutes())
  app.route('/api/categories', categoriesRoutes())
  app.route('/api/products', productsRoutes())
  app.route('/api/products', photosRoutes())
  app.route('/api/offers', offersRoutes())
  app.route('/api/choices', choicesRoutes())
  app.route('/api/list', listRoutes())
  app.route('/api/purchases', purchasesRoutes())
  app.route('/api/group', groupRoutes())
  app.route('/api/suggestions', suggestionsRoutes({ fetch: deps.aiFetch }))
  app.route('/api/barcode', barcodeRoutes({ fetch: deps.barcodeFetch }))
  app.route('/api/ai', aiRoutes({ fetch: deps.aiFetch }))

  app.notFound((c) => c.json({ error: 'Não encontrado' }, 404))

  app.onError((err, c) => {
    if (err instanceof HTTPException) return err.getResponse()
    console.error(err)
    return c.json({ error: 'Erro interno' }, 500)
  })

  return app
}

const app = createApp()

export default app
