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

// Numeric checks on the live DOM, printed next to each capture. They back up (not replace) looking at the PNGs.
function auditPage() {
  const issues = []
  const W = window.innerWidth
  const describe = (el) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''} "${(el.textContent ?? '').trim().slice(0, 28)}"`
  const visible = (el) => {
    const r = el.getBoundingClientRect()
    const st = getComputedStyle(el)
    return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none' && el.checkVisibility() && !el.closest('.visually-hidden')
  }
  const all = [...document.querySelectorAll('body *')].filter(visible)

  if (document.documentElement.scrollWidth > W + 1) issues.push(`horizontal scroll: scrollWidth ${document.documentElement.scrollWidth} > ${W}`)
  for (const el of all) {
    const r = el.getBoundingClientRect()
    if (r.right > W + 1 || r.left < -1) issues.push(`outside viewport: ${describe(el)} [${Math.round(r.left)}..${Math.round(r.right)}]`)
  }

  const hasOwnText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
  const small = new Set()
  for (const el of all) {
    if (!hasOwnText(el)) continue
    const size = parseFloat(getComputedStyle(el).fontSize)
    if (size < 15.99) small.add(`${describe(el)} ${size}px`)
  }
  for (const entry of [...small].slice(0, 6)) issues.push(`text under 16px: ${entry}`)

  for (const el of all) {
    if (!hasOwnText(el)) continue
    const range = document.createRange()
    range.selectNodeContents(el)
    const rects = [...range.getClientRects()]
    const box = el.getBoundingClientRect()
    if (rects.some((r) => r.right > box.right + 1.5 || r.left < box.left - 1.5) && getComputedStyle(el).display !== 'inline') {
      issues.push(`text sticks out of its box: ${describe(el)}`)
    }
    // list rows may break between amount and unit when the text column is only ~130px wide at 200%
    if (/€/.test(el.textContent ?? '') && el.children.length === 0 && !el.matches('.list-item-unit')) {
      const tops = new Set(rects.filter((r) => r.width > 0).map((r) => Math.round(r.top)))
      if (tops.size > 1) issues.push(`price wraps over lines: ${describe(el)}`)
    }
  }

  const bar = document.querySelector('.tabbar')
  if (bar) {
    const b = bar.getBoundingClientRect()
    for (const t of bar.querySelectorAll('.tab')) {
      const r = t.getBoundingClientRect()
      if (r.width < 44 || r.height < 44) issues.push(`tab target ${Math.round(r.width)}x${Math.round(r.height)}: ${t.textContent}`)
      const span = t.querySelector('span')
      const range = document.createRange()
      range.selectNodeContents(span)
      const tr = range.getBoundingClientRect()
      if (tr.right > r.right + 0.5 || tr.left < r.left - 0.5) issues.push(`tab label overflows its tab: ${t.textContent} (${Math.round(tr.width)}px in ${Math.round(r.width)}px)`)
    }
    const inContent = all.filter((e) => e.closest('.content') && !e.matches('.content'))
    const last = inContent.reduce((a, e) => (e.getBoundingClientRect().bottom > a.getBoundingClientRect().bottom ? e : a))
    const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1
    const hidden = last.getBoundingClientRect().bottom - b.top
    if (atEnd && hidden > 1) issues.push(`content hidden behind tab bar by ${Math.round(hidden)}px: ${describe(last)}`)
    issues.push(`info: tab bar ${Math.round(b.height)}px tall`)
  }

  const parse = (value) => {
    const m = /rgba?\(([^)]+)\)/.exec(value)
    if (m) {
      const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number)
      return { r, g, b, a }
    }
    const c = /color\(srgb ([^)]+)\)/.exec(value)
    if (c) {
      const [r, g, b, a = 1] = c[1].split(/[ /]+/).filter(Boolean).map(Number)
      return { r: r * 255, g: g * 255, b: b * 255, a }
    }
    return null
  }
  const lum = ({ r, g, b }) => {
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }
  const backdrop = (el) => {
    for (let n = el; n; n = n.parentElement) {
      const c = parse(getComputedStyle(n).backgroundColor)
      if (c && c.a > 0.99) return c
    }
    return { r: 255, g: 255, b: 255, a: 1 }
  }
  const low = new Set()
  for (const el of all) {
    if (!hasOwnText(el)) continue
    const fg = parse(getComputedStyle(el).color)
    if (!fg) continue
    const bg = backdrop(el)
    const [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x)
    const ratio = (hi + 0.05) / (lo + 0.05)
    const size = parseFloat(getComputedStyle(el).fontSize)
    const bold = Number(getComputedStyle(el).fontWeight) >= 700
    const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5
    if (ratio < need) low.add(`${describe(el)} ${ratio.toFixed(2)}:1`)
  }
  for (const entry of [...low].slice(0, 6)) issues.push(`low contrast: ${entry}`)

  // Overlapping text boxes, checked at the top of the page where sticky bars sit in their natural place.
  if (window.scrollY === 0) {
    const boxes = all
      .filter((el) => hasOwnText(el) && !el.closest('.tabbar'))
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
    let shown = 0
    for (let i = 0; i < boxes.length && shown < 5; i += 1) {
      for (let j = i + 1; j < boxes.length && shown < 5; j += 1) {
        const a = boxes[i]
        const b = boxes[j]
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left)
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top)
        if (w > 2 && h > 2) {
          issues.push(`text boxes overlap: ${describe(a.el)} / ${describe(b.el)}`)
          shown += 1
        }
      }
    }
  }
  return issues
}

async function save(page, name) {
  await page.waitForTimeout(250)
  await page.screenshot({ path: join(outDir, `${name}.png`) })
  const issues = await page.evaluate(auditPage)
  console.log(`shots/${name}.png`)
  for (const issue of issues) console.log(`    ${issue}`)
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
