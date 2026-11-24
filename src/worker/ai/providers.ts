import { z } from 'zod'
import { isSingleEmoji } from '../../shared/emoji'

export const PROVIDERS = ['gemini', 'anthropic', 'openai'] as const
export type Provider = (typeof PROVIDERS)[number]

export const DEFAULT_MODELS: Record<Provider, string> = {
  gemini: 'gemini-3.5-flash-lite',
  anthropic: 'claude-sonnet-4-5',
  openai: 'gpt-4.1-mini',
}

export class AiError extends Error {
  constructor(
    readonly kind: 'auth' | 'rate' | 'upstream' | 'format',
    message: string,
  ) {
    super(message)
  }
}

export const PROMPT = `Lê a imagem de um produto de supermercado (rótulo, embalagem ou etiqueta de preço).
Responde apenas com um objeto JSON com os campos que consegues ver com clareza, omitindo os outros. Não inventes valores.
Campos:
- "brand": marca (texto)
- "price": preço da embalagem em euros, como texto com vírgula, por exemplo "1,99"
- "packQty": tamanho da embalagem (número)
- "packUnit": uma de "g", "kg", "ml", "l", "un"
- "nutrition": objeto com valores por 100 g ou 100 ml: "energyKcal", "fat", "saturates", "carbs", "sugars", "fibre", "protein", "salt" (números, em kcal ou g)`

type Base = { provider: Provider; model: string; apiKey: string; fetch: typeof fetch }
type Image = { mime: string; data: string }
type Call = Base & { image: Image }

async function post(fetchFn: typeof fetch, url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  let res: Response
  try {
    res = await fetchFn(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
  } catch {
    throw new AiError('upstream', 'Não foi possível contactar o fornecedor de IA.')
  }
  if (res.status === 401 || res.status === 403) throw new AiError('auth', 'O fornecedor recusou a chave.')
  if (res.status === 429) throw new AiError('rate', 'Limite de pedidos do fornecedor atingido. Tente mais tarde.')
  if (!res.ok) throw new AiError('upstream', `O fornecedor de IA devolveu um erro (${res.status}).`)
  try {
    return await res.json()
  } catch {
    throw new AiError('upstream', 'Resposta inválida do fornecedor de IA.')
  }
}

function requestText({ provider, model, apiKey, fetch: f }: Base, prompt: string, image?: Image, json = true): Promise<unknown> {
  if (provider === 'gemini') {
    return post(f, `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { 'x-goog-api-key': apiKey }, {
      contents: [{ parts: [{ text: prompt }, ...(image ? [{ inline_data: { mime_type: image.mime, data: image.data } }] : [])] }],
      ...(json && { generationConfig: { responseMimeType: 'application/json' } }),
    })
  }
  if (provider === 'anthropic') {
    return post(f, 'https://api.anthropic.com/v1/messages', { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }, {
      model,
      max_tokens: 1024,
      messages: [
        {
          role: 'user',
          content: [
            ...(image ? [{ type: 'image', source: { type: 'base64', media_type: image.mime, data: image.data } }] : []),
            { type: 'text', text: prompt },
          ],
        },
      ],
    })
  }
  return post(f, 'https://api.openai.com/v1/chat/completions', { authorization: `Bearer ${apiKey}` }, {
    model,
    ...(json && { response_format: { type: 'json_object' } }),
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          ...(image ? [{ type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.data}` } }] : []),
        ],
      },
    ],
  })
}

function pickText(provider: Provider, payload: any): string | undefined {
  if (provider === 'gemini') return payload?.candidates?.[0]?.content?.parts?.[0]?.text
  if (provider === 'anthropic') return payload?.content?.find?.((part: any) => part?.type === 'text')?.text
  return payload?.choices?.[0]?.message?.content
}

const num = z.number().min(0).max(100_000)
const priceValue = z.union([z.string(), z.number()]).transform((v) => String(v).replace('.', ','))

export const extraction = z.object({
  brand: z.string().trim().min(1).max(80).optional(),
  price: priceValue.optional(),
  packQty: z.number().positive().max(1_000_000).optional(),
  packUnit: z.enum(['g', 'kg', 'ml', 'l', 'un']).optional(),
  nutrition: z
    .object({
      energyKcal: num.optional(),
      fat: num.optional(),
      saturates: num.optional(),
      carbs: num.optional(),
      sugars: num.optional(),
      fibre: num.optional(),
      protein: num.optional(),
      salt: num.optional(),
    })
    .optional(),
})

export type Extraction = z.infer<typeof extraction>

export async function extractFromImage(call: Call): Promise<Extraction> {
  const payload = await requestText(call, PROMPT, call.image)
  const text = pickText(call.provider, payload)
  if (!text) throw new AiError('format', 'A IA não devolveu texto.')
  const json = text.match(/\{[\s\S]*\}/)?.[0]
  let data: unknown
  try {
    data = JSON.parse(json ?? '')
  } catch {
    throw new AiError('format', 'A IA não devolveu dados legíveis. Tente outra foto.')
  }
  const parsed = extraction.safeParse(data)
  if (parsed.success) return parsed.data
  // Keep only the fields that validate on their own.
  const out: Record<string, unknown> = {}
  for (const [key, schema] of Object.entries(extraction.shape)) {
    const value = (data as Record<string, unknown>)?.[key]
    const field = schema.safeParse(value)
    if (value !== undefined && field.success && field.data !== undefined) out[key] = field.data
  }
  return out as Extraction
}

const EMOJI_PROMPT = (name: string) =>
  `Responde apenas com um único emoji que represente este produto de supermercado: "${name.replace(/["\n]/g, ' ')}". Sem texto, sem aspas.`

export async function suggestEmoji(call: Base & { name: string }): Promise<string | null> {
  const payload = await requestText(call, EMOJI_PROMPT(call.name), undefined, false)
  const text = pickText(call.provider, payload)?.trim()
  if (!text) return null
  const first = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)][0]?.segment
  return first && isSingleEmoji(first) ? first : null
}

export type ReviewInput = {
  days: number
  suggestions: { productId: string; productName: string; qty: number; intervalDays: number; lastDaysAgo: number }[]
  catalog: { productId: string; productName: string }[]
}

export const reviewItem = z.object({
  productId: z.string().min(1),
  qty: z.number().positive().max(1000),
  reason: z.string().trim().max(120).optional(),
})
const reviewOutput = z.object({ items: z.array(z.unknown()).max(100) })

const REVIEW_PROMPT = (input: ReviewInput) =>
  `És um assistente de compras de supermercado. O utilizador vai fazer compras para ${input.days} dias.
Abaixo estão as sugestões calculadas a partir do histórico (quantidade, de quantos em quantos dias costuma comprar, há quantos dias comprou) e o catálogo de produtos que existem.
Revê a lista: podes ajustar quantidades, remover o que não faz sentido e acrescentar produtos do catálogo que costumam ir juntos ou que parecem em falta.
Usa APENAS productId que existam no catálogo. Não inventes produtos.
Responde só com JSON: {"items":[{"productId":"...","qty":número,"reason":"curto, em português"}]}

Sugestões: ${JSON.stringify(input.suggestions)}
Catálogo: ${JSON.stringify(input.catalog)}`

export async function reviewSuggestions(call: Base & { input: ReviewInput }): Promise<unknown[]> {
  const payload = await requestText(call, REVIEW_PROMPT(call.input))
  const text = pickText(call.provider, payload)
  if (!text) throw new AiError('format', 'A IA não devolveu texto.')
  const json = text.match(/\{[\s\S]*\}/)?.[0]
  let data: unknown
  try {
    data = JSON.parse(json ?? '')
  } catch {
    throw new AiError('format', 'A IA não devolveu dados legíveis. Tente outra vez.')
  }
  const parsed = reviewOutput.safeParse(data)
  if (!parsed.success) throw new AiError('format', 'A IA não devolveu dados legíveis. Tente outra vez.')
  return parsed.data.items
}
