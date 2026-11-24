import { env } from 'cloudflare:workers'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../src/worker/index'
import { parseNutriments, parseQuantity } from '../../src/worker/routes/barcode'
import { applyMigrations, createSession, resetDatabase, USER_A } from './helpers'

const offBody = {
  status: 1,
  product: {
    product_name: 'Leite Meio Gordo',
    brands: 'Mimosa, Outra',
    quantity: '1 L',
    nutriments: { 'energy-kcal_100g': 46, 'fat_100g': 1.6, 'proteins_100g': 3.2, 'salt_100g': 0.1, 'sugars_100g': 'x' },
  },
}

let session: string
const get = (barcodeFetch: typeof fetch, ean: string) =>
  createApp({ barcodeFetch }).request(`http://example.com/api/barcode/${ean}`, { headers: { cookie: `session=${session}` } }, env)

beforeAll(applyMigrations)
beforeEach(async () => {
  await resetDatabase()
  session = await createSession(USER_A)
})

describe('código de barras', () => {
  it('lê marca, tamanho e nutrição', async () => {
    const f = vi.fn(async (_url: string | URL | Request) => Response.json(offBody))
    const res = await get(f as unknown as typeof fetch, '5601234567890')
    expect(await res.json()).toEqual({
      found: true,
      name: 'Leite Meio Gordo',
      brand: 'Mimosa',
      packQty: 1,
      packUnit: 'l',
      nutrition: { energyKcal: 46, fat: 1.6, protein: 3.2, salt: 0.1 },
    })
    expect(String(f.mock.calls[0]![0])).toContain('/5601234567890.json')
  })

  it('produto desconhecido dá found: false', async () => {
    expect(await (await get((async () => Response.json({ status: 0 })) as typeof fetch, '5601234567890')).json()).toEqual({ found: false })
    expect(await (await get((async () => new Response('', { status: 404 })) as typeof fetch, '5601234567890')).json()).toEqual({ found: false })
  })

  it('serviço em baixo ou sem rede dá 502 com mensagem', async () => {
    expect((await get((async () => new Response('', { status: 503 })) as typeof fetch, '5601234567890')).status).toBe(502)
    expect((await get((async () => { throw new Error('rede') }) as typeof fetch, '5601234567890')).status).toBe(502)
  })

  it('recusa códigos inválidos sem chamar o serviço', async () => {
    const f = vi.fn()
    expect((await get(f as unknown as typeof fetch, 'abc')).status).toBe(400)
    expect((await get(f as unknown as typeof fetch, '123')).status).toBe(400)
    expect(f).not.toHaveBeenCalled()
  })

  it('exige sessão', async () => {
    const res = await createApp({ barcodeFetch: vi.fn() as unknown as typeof fetch }).request('http://example.com/api/barcode/5601234567890', {}, env)
    expect(res.status).toBe(401)
  })
})

describe('parseQuantity e parseNutriments', () => {
  it('converte unidades e ignora formatos ambíguos', () => {
    expect(parseQuantity('400 g')).toEqual({ packQty: 400, packUnit: 'g' })
    expect(parseQuantity('1,5 L')).toEqual({ packQty: 1.5, packUnit: 'l' })
    expect(parseQuantity('33 cl')).toEqual({ packQty: 330, packUnit: 'ml' })
    expect(parseQuantity('6 x 1 L')).toBeNull()
    expect(parseQuantity(undefined)).toBeNull()
    expect(parseNutriments({})).toBeNull()
  })
})
