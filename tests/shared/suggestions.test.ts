import { describe, expect, it } from 'vitest'
import { median, statsByProduct, suggestList, type PurchaseRow } from '../../src/shared/suggestions'

const NOW = new Date('2026-11-24T12:00:00.000Z')
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString()
const row = (productId: string, daysAgo: number, qty = 1, tripId = `t${daysAgo}`): PurchaseRow => ({ productId, tripId, qty, boughtAt: ago(daysAgo) })
const names = new Map([
  ['milk', 'Leite'],
  ['rice', 'Arroz'],
  ['salt', 'Sal'],
])
const run = (rows: PurchaseRow[], days = 7, onList: string[] = []) => suggestList(rows, names, new Set(onList), days, NOW)

describe('median', () => {
  it('ímpar, par e vazio', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([1, 2, 3, 10])).toBe(2.5)
    expect(median([])).toBe(0)
  })
})

describe('statsByProduct', () => {
  it('soma as quantidades do mesmo produto na mesma ida e ordena por data', () => {
    const stats = statsByProduct([row('milk', 5, 1, 'a'), row('milk', 5, 2, 'a'), row('milk', 10, 1, 'b')])
    expect(stats.get('milk')?.qtys).toEqual([1, 3])
    expect(stats.get('milk')?.dates[0]).toBeLessThan(stats.get('milk')?.dates[1] ?? 0)
  })

  it('ignora datas inválidas', () => {
    expect(statsByProduct([{ productId: 'milk', tripId: 't', qty: 1, boughtAt: 'ontem' }]).size).toBe(0)
  })
})

describe('suggestList', () => {
  it('sugere o que costuma acabar dentro da janela, com a quantidade proporcional', () => {
    // leite de 5 em 5 dias, 2 de cada vez, última há 4 dias: acaba daqui a 1 dia
    const [milk] = run([row('milk', 14, 2), row('milk', 9, 2), row('milk', 4, 2)])
    expect(milk).toMatchObject({ productId: 'milk', intervalDays: 5, typicalQty: 2, purchases: 3, qty: 3 })
    expect(milk?.lastDaysAgo).toBeCloseTo(4, 5)
    expect(milk?.daysUntilDue).toBeCloseTo(1, 5)
  })

  it('não sugere o que só acaba depois da janela', () => {
    expect(run([row('rice', 40), row('rice', 10)], 7)).toEqual([]) // intervalo 30, última há 10: faltam 20 dias
    expect(run([row('rice', 40), row('rice', 10)], 30)).toHaveLength(1)
  })

  it('com intervalo maior que a janela, a quantidade é a típica', () => {
    const [rice] = run([row('rice', 60, 3), row('rice', 30, 3)], 7)
    expect(rice).toMatchObject({ intervalDays: 30, qty: 3 })
    expect(rice?.daysUntilDue).toBeCloseTo(0, 5)
  })

  it('o que está atrasado aparece primeiro', () => {
    const list = run([row('milk', 30), row('milk', 25), row('milk', 15), row('rice', 12), row('rice', 6)])
    expect(list.map((s) => s.productId)).toEqual(['milk', 'rice'])
    expect(list[0]?.daysUntilDue).toBeLessThan(0)
  })

  it('exige pelo menos 2 compras e ignora produtos já na lista ou que já não existem', () => {
    expect(run([row('milk', 3)])).toEqual([])
    const rows = [row('milk', 10), row('milk', 5), row('salt', 10), row('salt', 5), row('ghost', 10), row('ghost', 5)]
    expect(run(rows, 7, ['milk']).map((s) => s.productId)).toEqual(['salt'])
  })

  it('duas idas no mesmo dia contam como intervalo de 1 dia', () => {
    const [milk] = run([row('milk', 2, 1, 'a'), row('milk', 2, 1, 'b')])
    expect(milk?.intervalDays).toBe(1)
  })

  it('janela inválida não sugere nada e a quantidade nunca é inferior a 1', () => {
    expect(run([row('milk', 10), row('milk', 5)], 0)).toEqual([])
    expect(run([row('milk', 10, 0.2), row('milk', 5, 0.2)]).every((s) => s.qty >= 1)).toBe(true)
  })
})
