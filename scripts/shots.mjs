// Captures the built app in Chrome with a mocked API, for visual review.
// Usage: npm run build && npm run shots   (PNGs go to shots/, which git ignores)
import { createServer } from 'node:http'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const dist = join(root, 'dist')
const outDir = join(root, 'shots')
const fixture = JSON.parse(await readFile(join(root, 'scripts', 'shots-fixture.json'), 'utf8'))

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
}

if (!existsSync(join(dist, 'index.html'))) {
  console.error('dist/index.html not found. Run `npm run build` first.')
  process.exit(1)
}

const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)
  const candidate = normalize(join(dist, path))
  let file = candidate.startsWith(dist + sep) && extname(candidate) ? candidate : join(dist, 'index.html')
  if (!existsSync(file)) file = join(dist, 'index.html')
  try {
    const body = await readFile(file)
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const origin = `http://127.0.0.1:${server.address().port}`

const USER = { id: 'user-1', email: 'miguel@example.com', name: 'Miguel Silva' }
const json = (route, status, body) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

async function newContext(browser, { width = 390, height = 844, dark = false, auth = true, offline = false, storeId = 'store-lidl', bigText = false }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    colorScheme: dark ? 'dark' : 'light',
    locale: 'pt-PT',
    timezoneId: 'Europe/Lisbon',
    serviceWorkers: 'block',
  })
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    const path = url.pathname
    if (path.startsWith('/auth/')) return route.fulfill({ status: 404, body: '' })
    if (path === '/api/me') return auth ? json(route, 200, USER) : json(route, 401, { error: 'Sem sessão' })
    if (path === '/api/snapshot') {
      if (!auth) return json(route, 401, { error: 'Sem sessão' })
      if (offline) return route.abort('internetdisconnected')
      return json(route, 200, fixture)
    }
    if (path.startsWith('/api/')) return json(route, 200, { id: 'new-id', ok: true })
    return route.continue()
  })
  await context.addInitScript(
    ({ storeId, bigText }) => {
      try {
        if (storeId && !localStorage.getItem('app-compras.currentStoreId')) {
          localStorage.setItem('app-compras.currentStoreId', storeId)
        }
      } catch {}
      if (bigText) {
        const style = document.createElement('style')
        style.textContent = 'html { font-size: 200% !important; }'
        document.addEventListener('DOMContentLoaded', () => document.head.appendChild(style))
      }
    },
    { storeId, bigText },
  )
  return context
}

async function seedOffline(browser, opts) {
  // Online first so IndexedDB holds the snapshot, then reload with the API failing.
  const context = await newContext(browser, { ...opts, offline: false })
  const page = await context.newPage()
  await page.goto(origin)
  await page.getByRole('navigation', { name: 'Navegação principal' }).waitFor()
  await page.waitForTimeout(500)
  await page.close()
  return context
}

async function save(page, name) {
  await page.waitForTimeout(250)
  await page.screenshot({ path: join(outDir, `${name}.png`) })
  console.log(`shots/${name}.png`)
}

// Top of the page, then further screenfuls (the tab bar is fixed, so full-page shots would lie).
async function saveScrolled(page, name, maxParts = 3) {
  await page.evaluate(() => window.scrollTo(0, 0))
  await save(page, name)
  const { height, total } = await page.evaluate(() => ({
    height: window.innerHeight,
    total: document.documentElement.scrollHeight,
  }))
  const maxY = Math.max(0, total - height)
  const step = height - 160
  for (let part = 2; part <= maxParts; part += 1) {
    const y = Math.min((part - 1) * step, maxY)
    if (y <= (part - 2) * step && part > 2) break
    await page.evaluate((to) => window.scrollTo(0, to), y)
    await save(page, `${name}-${part}`)
    if (y >= maxY) break
  }
  await page.evaluate(() => window.scrollTo(0, 0))
}

const tab = (page, name) => page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name })

async function openApp(page) {
  await page.goto(origin)
  await page.getByRole('navigation', { name: 'Navegação principal' }).waitFor()
  await page.evaluate(() => document.fonts.ready)
}

async function compare(page, prefix, { sameBrand = true } = {}) {
  await tab(page, 'Comparar').click()
  await page.getByRole('button', { name: 'Leite meio-gordo' }).click()
  await page.getByRole('heading', { name: 'Leite meio-gordo' }).waitFor()
  await saveScrolled(page, `${prefix}-comparar-qualquer-marca`)
  if (sameBrand) {
    await page.getByRole('button', { name: 'Mesma marca' }).click()
    await saveScrolled(page, `${prefix}-comparar-mesma-marca`)
  }
}

const browser = await chromium.launch({ channel: 'chrome', headless: true }).catch((error) => {
  console.error(`Could not launch the installed Chrome: ${error.message}`)
  server.close()
  process.exit(1)
})

await rm(outDir, { recursive: true, force: true })
await mkdir(outDir, { recursive: true })

let failed = false
async function scenario(name, fn) {
  try {
    await fn()
  } catch (error) {
    failed = true
    console.error(`FAILED ${name}: ${error.message}`)
  }
}

for (const dark of [false, true]) {
  const mode = dark ? 'escuro' : 'claro'

  await scenario(`main-${mode}`, async () => {
    const context = await newContext(browser, { dark })
    const page = await context.newPage()
    await openApp(page)
    await saveScrolled(page, `${mode}-lista`, 4)

    await compare(page, mode)

    await tab(page, 'Produtos').click()
    await page.getByRole('heading', { name: 'Produtos' }).waitFor()
    await save(page, `${mode}-produtos`)

    await page.getByRole('button', { name: 'Leite meio-gordo' }).click()
    await page.getByRole('heading', { name: 'Leite meio-gordo' }).waitFor()
    await saveScrolled(page, `${mode}-produto-detalhe`, 3)

    await page.getByRole('button', { name: 'Adicionar oferta' }).first().click()
    await page.waitForTimeout(300)
    await saveScrolled(page, `${mode}-oferta-formulario`, 3)

    await tab(page, 'Definições').click()
    await page.getByRole('heading', { name: 'Definições' }).waitFor()
    await page.getByText('miguel@example.com').waitFor()
    await saveScrolled(page, `${mode}-definicoes`, 2)
    await context.close()
  })

  await scenario(`login-${mode}`, async () => {
    const context = await newContext(browser, { dark, auth: false, storeId: null })
    const page = await context.newPage()
    await page.goto(origin)
    await page.getByRole('link', { name: 'Entrar com Google' }).waitFor()
    await page.evaluate(() => document.fonts.ready)
    await save(page, `${mode}-login`)
    await context.close()
  })
}

for (const [label, bigText] of [['100', false], ['200', true]]) {
  await scenario(`small-${label}`, async () => {
    const context = await newContext(browser, { width: 320, height: 640, bigText })
    const page = await context.newPage()
    await openApp(page)
    await saveScrolled(page, `claro-320-texto${label}-lista`, 5)
    await compare(page, `claro-320-texto${label}`, { sameBrand: false })
    await tab(page, 'Definições').click()
    await page.getByRole('heading', { name: 'Definições' }).waitFor()
    await saveScrolled(page, `claro-320-texto${label}-definicoes`, 2)
    await context.close()
  })
}

await scenario('offline', async () => {
  const seeded = await newContext(browser, {})
  const seedPage = await seeded.newPage()
  await openApp(seedPage)
  await seedPage.waitForTimeout(500)
  const state = await seeded.storageState({ indexedDB: true })
  await seeded.close()
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    colorScheme: 'light',
    locale: 'pt-PT',
    serviceWorkers: 'block',
    storageState: state,
  })
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/api/snapshot') return route.abort('internetdisconnected')
    if (url.pathname === '/api/me') return json(route, 200, USER)
    return route.continue()
  })
  const page = await context.newPage()
  await page.goto(origin)
  await page.getByRole('status').filter({ hasText: 'Sem ligação' }).waitFor()
  await save(page, 'claro-offline-lista')
  await context.close()
})

await browser.close()
server.close()
if (failed) process.exit(1)
