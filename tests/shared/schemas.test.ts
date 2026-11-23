import { describe, expect, it } from 'vitest'
import { choiceInput, listItemInput, offerInput, productInput, storeInput } from '../../src/shared/schemas'

const validPack = {
  productId: 'p1',
  storeId: 's1',
  brand: 'Pingo Doce',
  priceMode: 'pack',
  price: '1,99',
  packQty: 500,
  packUnit: 'g',
}

function messages(result: { success: boolean; error?: { issues: { message: string }[] } }) {
  return result.error?.issues.map((i) => i.message) ?? []
}

describe('storeInput / productInput', () => {
  it('aceita nomes válidos e corta espaços', () => {
    expect(storeInput.parse({ name: '  Continente ' })).toEqual({ name: 'Continente' })
    expect(productInput.parse({ name: 'Arroz', kind: 'weight' })).toEqual({ name: 'Arroz', kind: 'weight' })
  })

  it('rejeita nome vazio com mensagem em português', () => {
    expect(messages(storeInput.safeParse({ name: '   ' }))).toContain('Indique um nome.')
  })

  it('rejeita tipo de unidade desconhecido', () => {
    expect(productInput.safeParse({ name: 'Arroz', kind: 'volts' }).success).toBe(false)
  })
})

describe('offerInput', () => {
  it('converte o preço escrito em texto para cêntimos', () => {
    const parsed = offerInput.parse(validPack)
    expect(parsed.priceCents).toBe(199)
    expect('price' in parsed).toBe(false)
  })

  it('aceita ponto e vírgula como separador decimal', () => {
    expect(offerInput.parse({ ...validPack, price: '1.99' }).priceCents).toBe(199)
  })

  it('rejeita preço inválido com mensagem em português', () => {
    for (const price of ['abc', '0', '', '-1', '1,999']) {
      const result = offerInput.safeParse({ ...validPack, price })
      expect(result.success, price).toBe(false)
      expect(messages(result)).toContain('Preço inválido. Escreva, por exemplo, 1,99.')
    }
  })

  it('rejeita um preço que não é texto', () => {
    expect(offerInput.safeParse({ ...validPack, price: 199 }).success).toBe(false)
  })

  it('rejeita quantidade da embalagem acima de 1.000.000, zero e negativa', () => {
    for (const packQty of [1_000_001, 0, -5]) {
      const result = offerInput.safeParse({ ...validPack, packQty })
      expect(result.success, String(packQty)).toBe(false)
    }
    expect(messages(offerInput.safeParse({ ...validPack, packQty: 1_000_001 }))).toContain(
      'A quantidade não pode exceder 1.000.000.',
    )
    expect(messages(offerInput.safeParse({ ...validPack, packQty: 0 }))).toContain(
      'A quantidade tem de ser maior que zero.',
    )
    expect(offerInput.safeParse({ ...validPack, packQty: 1_000_000 }).success).toBe(true)
  })

  it('exige quantidade e unidade da embalagem no modo "pack"', () => {
    const { packQty: _q, packUnit: _u, ...rest } = validPack
    const result = offerInput.safeParse(rest)
    expect(result.success).toBe(false)
    expect(messages(result)).toContain('Indique a quantidade da embalagem.')
    expect(messages(result)).toContain('Indique a unidade da embalagem.')
  })

  it('aceita o modo "per_base" sem embalagem', () => {
    const { packQty: _q, packUnit: _u, ...rest } = validPack
    expect(offerInput.safeParse({ ...rest, priceMode: 'per_base' }).success).toBe(true)
  })

  it('rejeita qualidade fora de 1 a 5', () => {
    for (const quality of [0, 6, 2.5, -1]) {
      expect(offerInput.safeParse({ ...validPack, quality }).success, String(quality)).toBe(false)
    }
    expect(messages(offerInput.safeParse({ ...validPack, quality: 6 }))).toContain(
      'A qualidade tem de ser um número inteiro de 1 a 5.',
    )
    for (const quality of [1, 3, 5]) {
      expect(offerInput.safeParse({ ...validPack, quality }).success).toBe(true)
    }
  })

  it('rejeita marca vazia', () => {
    expect(messages(offerInput.safeParse({ ...validPack, brand: ' ' }))).toContain('Indique a marca.')
  })

  it('aceita nutrição e notas opcionais', () => {
    const parsed = offerInput.parse({ ...validPack, nutrition: { energyKcal: 350, protein: 7 }, notes: 'Em promoção' })
    expect(parsed.nutrition).toEqual({ energyKcal: 350, protein: 7 })
    expect(parsed.notes).toBe('Em promoção')
  })

  it('rejeita valores nutricionais negativos', () => {
    expect(offerInput.safeParse({ ...validPack, nutrition: { fat: -1 } }).success).toBe(false)
  })
})

describe('choiceInput', () => {
  it('exige offerId quando a escolha é uma oferta', () => {
    const result = choiceInput.safeParse({ productId: 'p1', kind: 'offer', offerId: null })
    expect(result.success).toBe(false)
    expect(messages(result)).toContain('Escolha uma oferta.')
  })

  it('aceita "cheapest" sem offerId e uma oferta com offerId', () => {
    expect(choiceInput.safeParse({ productId: 'p1', kind: 'cheapest' }).success).toBe(true)
    expect(choiceInput.safeParse({ productId: 'p1', kind: 'offer', offerId: 'o1' }).success).toBe(true)
  })
})

describe('listItemInput', () => {
  it('aceita quantidade positiva', () => {
    expect(listItemInput.parse({ productId: 'p1', qty: 2 })).toEqual({ productId: 'p1', qty: 2 })
  })

  it('rejeita quantidade zero ou negativa', () => {
    for (const qty of [0, -1]) {
      expect(messages(listItemInput.safeParse({ productId: 'p1', qty }))).toContain(
        'A quantidade tem de ser maior que zero.',
      )
    }
  })
})
