import { z } from 'zod'
import { isSingleEmoji } from './emoji'
import { parsePriceInput } from './units'

export const MAX_PACK_QTY = 1_000_000

const requiredText = (missing: string, max: number) =>
  z
    .string({ error: missing })
    .trim()
    .min(1, missing)
    .max(max, `Use no máximo ${max} caracteres.`)

const id = z.string({ error: 'Identificador em falta.' }).min(1, 'Identificador em falta.')

const unit = z.enum(['g', 'kg', 'ml', 'l', 'un'], { error: 'Unidade inválida.' })
const unitKind = z.enum(['weight', 'volume', 'count'], { error: 'Tipo de unidade inválido.' })

const nutritionValue = z
  .number({ error: 'Valor nutricional inválido.' })
  .min(0, 'O valor nutricional não pode ser negativo.')
  .max(100_000, 'Valor nutricional demasiado grande.')

const nutrition = z.object({
  energyKcal: nutritionValue.optional(),
  fat: nutritionValue.optional(),
  saturates: nutritionValue.optional(),
  carbs: nutritionValue.optional(),
  sugars: nutritionValue.optional(),
  fibre: nutritionValue.optional(),
  protein: nutritionValue.optional(),
  salt: nutritionValue.optional(),
})

const priceText = z.string({ error: 'Indique o preço.' }).transform((text, ctx) => {
  const cents = parsePriceInput(text)
  if (cents === null) {
    ctx.issues.push({ code: 'custom', message: 'Preço inválido. Escreva, por exemplo, 1,99.', input: text })
    return z.NEVER
  }
  return cents
})

export const storeInput = z.object({
  name: requiredText('Indique um nome.', 80),
})

export const emojiInput = z
  .string({ error: 'Emoji inválido.' })
  .refine(isSingleEmoji, 'Use um único emoji.')

export const categoryInput = z.object({
  name: requiredText('Indique um nome.', 40),
  emoji: emojiInput.nullable().optional(),
})

export const productInput = z.object({
  name: requiredText('Indique um nome.', 80),
  kind: unitKind,
  categoryId: id.nullable().optional(),
  emoji: emojiInput.nullable().optional(),
})

export const offerInput = z
  .object({
    productId: id,
    storeId: id,
    brand: requiredText('Indique a marca.', 80),
    priceMode: z.enum(['pack', 'per_base'], { error: 'Modo de preço inválido.' }),
    price: priceText,
    packQty: z
      .number({ error: 'Quantidade inválida.' })
      .positive('A quantidade tem de ser maior que zero.')
      .max(MAX_PACK_QTY, 'A quantidade não pode exceder 1.000.000.')
      .optional(),
    packUnit: unit.optional(),
    nutrition: nutrition.optional(),
    quality: z
      .number({ error: 'A qualidade tem de ser um número inteiro de 1 a 5.' })
      .int('A qualidade tem de ser um número inteiro de 1 a 5.')
      .min(1, 'A qualidade tem de ser um número inteiro de 1 a 5.')
      .max(5, 'A qualidade tem de ser um número inteiro de 1 a 5.')
      .optional(),
    notes: z.string().trim().max(500, 'Use no máximo 500 caracteres.').optional(),
  })
  .superRefine((offer, ctx) => {
    if (offer.priceMode !== 'pack') return
    if (offer.packQty === undefined) {
      ctx.addIssue({ code: 'custom', path: ['packQty'], message: 'Indique a quantidade da embalagem.' })
    }
    if (offer.packUnit === undefined) {
      ctx.addIssue({ code: 'custom', path: ['packUnit'], message: 'Indique a unidade da embalagem.' })
    }
  })
  .transform(({ price, ...rest }) => ({ ...rest, priceCents: price }))

export const choiceInput = z
  .object({
    productId: id,
    kind: z.enum(['offer', 'cheapest'], { error: 'Tipo de escolha inválido.' }),
    offerId: z.string().min(1).nullable().optional(),
  })
  .superRefine((choice, ctx) => {
    if (choice.kind === 'offer' && !choice.offerId) {
      ctx.addIssue({ code: 'custom', path: ['offerId'], message: 'Escolha uma oferta.' })
    }
  })

export const listItemInput = z.object({
  productId: id,
  qty: z
    .number({ error: 'Quantidade inválida.' })
    .positive('A quantidade tem de ser maior que zero.')
    .max(MAX_PACK_QTY, 'A quantidade não pode exceder 1.000.000.'),
  bought: z.boolean({ error: 'Valor inválido.' }).optional(),
})

export const purchaseItemPatch = z.object({
  storeId: id.nullable().optional(),
  price: priceText.nullable().optional(),
  qty: z
    .number({ error: 'Quantidade inválida.' })
    .positive('A quantidade tem de ser maior que zero.')
    .max(MAX_PACK_QTY, 'A quantidade não pode exceder 1.000.000.')
    .optional(),
})

export const restoreTripInput = z.object({ bought: z.boolean({ error: 'Valor inválido.' }).optional() })

export const storeDiscountInput = z.object({
  percent: z
    .number({ error: 'Indique a percentagem.' })
    .gt(0, 'A percentagem tem de ser maior que zero.')
    .max(90, 'A percentagem não pode exceder 90.')
    .nullable(),
  until: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.')
    .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), 'Data inválida.')
    .nullable()
    .optional(),
  note: z.string().trim().max(200, 'Use no máximo 200 caracteres.').optional(),
})
