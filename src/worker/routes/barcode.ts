import { Hono } from 'hono'
import type { Nutrition, Unit } from '../../shared/types'
import type { AppBindings } from '../auth'
import { fail } from './http'

const OFF_URL = 'https://world.openfoodfacts.org/api/v2/product'
const FIELDS = 'product_name,brands,quantity,nutriments'
const USER_AGENT = 'app-compras/0.1 (uso pessoal)'
const EAN = /^(\d{8}|\d{12,14})$/

export type BarcodeResult = {
  found: true
  name: string
  brand: string
  packQty: number | null
  packUnit: Unit | null
  nutrition: Nutrition | null
}

const UNITS: Record<string, { unit: Unit; factor: number }> = {
  g: { unit: 'g', factor: 1 },
  kg: { unit: 'kg', factor: 1 },
  ml: { unit: 'ml', factor: 1 },
  l: { unit: 'l', factor: 1 },
  cl: { unit: 'ml', factor: 10 },
  dl: { unit: 'ml', factor: 100 },
}

export function parseQuantity(text: unknown): { packQty: number; packUnit: Unit } | null {
  if (typeof text !== 'string') return null
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|cl|dl|l)\s*$/i.exec(text)
  if (!match) return null
  const unit = UNITS[match[2]!.toLowerCase()]
  const qty = Number(match[1]!.replace(',', '.')) * (unit?.factor ?? 1)
  if (!unit || !Number.isFinite(qty) || qty <= 0) return null
  return { packQty: Math.round(qty * 1000) / 1000, packUnit: unit.unit }
}

const NUTRIMENTS: [keyof Nutrition, string][] = [
  ['energyKcal', 'energy-kcal_100g'],
  ['fat', 'fat_100g'],
  ['saturates', 'saturated-fat_100g'],
  ['carbs', 'carbohydrates_100g'],
  ['sugars', 'sugars_100g'],
  ['fibre', 'fiber_100g'],
  ['protein', 'proteins_100g'],
  ['salt', 'salt_100g'],
]

export function parseNutriments(raw: unknown): Nutrition | null {
  if (typeof raw !== 'object' || raw === null) return null
  const out: Nutrition = {}
  for (const [key, source] of NUTRIMENTS) {
    const value = (raw as Record<string, unknown>)[source]
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) out[key] = Math.round(value * 100) / 100
  }
  return Object.keys(out).length > 0 ? out : null
}

export function parseProduct(body: unknown): BarcodeResult | null {
  if (typeof body !== 'object' || body === null) return null
  const { status, product } = body as { status?: unknown; product?: Record<string, unknown> }
  if (status !== 1 || !product) return null
  const name = typeof product.product_name === 'string' ? product.product_name.trim() : ''
  const brand = typeof product.brands === 'string' ? (product.brands.split(',')[0] ?? '').trim() : ''
  const pack = parseQuantity(product.quantity)
  return { found: true, name, brand, packQty: pack?.packQty ?? null, packUnit: pack?.packUnit ?? null, nutrition: parseNutriments(product.nutriments) }
}

export function barcodeRoutes(deps: { fetch?: typeof fetch } = {}) {
  const routes = new Hono<AppBindings>()

  routes.get('/:ean', async (c) => {
    const ean = c.req.param('ean')
    if (!EAN.test(ean)) fail(400, 'Código de barras inválido.')
    const doFetch = deps.fetch ?? fetch
    let response: Response
    try {
      response = await doFetch(`${OFF_URL}/${ean}.json?fields=${FIELDS}`, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(6000),
      })
    } catch {
      return c.json({ error: 'O Open Food Facts não respondeu. Preencha à mão ou tente mais tarde.' }, 502)
    }
    if (response.status === 404) return c.json({ found: false })
    if (!response.ok) return c.json({ error: 'O Open Food Facts não respondeu. Preencha à mão ou tente mais tarde.' }, 502)
    let body: unknown
    try {
      body = await response.json()
    } catch {
      return c.json({ error: 'Resposta inválida do Open Food Facts.' }, 502)
    }
    return c.json(parseProduct(body) ?? { found: false })
  })

  return routes
}
