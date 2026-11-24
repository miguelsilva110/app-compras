import { describe, expect, it } from 'vitest'
import { monthKey, summarizeSpending, type SummaryRow } from '../../src/shared/summary'

const row = (over: Partial<SummaryRow>): SummaryRow => ({
  tripId: 't1', boughtAt: '2026-11-10T10:00:00Z', qty: 1, unitPriceCents: 100, storeName: 'Lidl', categoryName: 'Laticínios', ...over,
})

describe('resumo de gastos', () => {
  it('usa o fuso de Lisboa para o mês', () => {
    expect(monthKey('2026-11-30T23:30:00Z')).toBe('2026-11')
    expect(monthKey('2026-07-31T23:30:00Z')).toBe('2026-08')
  })

  it('agrupa por mês, categoria e loja, e ignora o que não tem preço no total', () => {
    const months = summarizeSpending([
      row({ qty: 2, unitPriceCents: 150 }),
      row({ tripId: 't2', unitPriceCents: 200, storeName: 'Continente', categoryName: null }),
      row({ tripId: 't2', unitPriceCents: null }),
      row({ tripId: 't3', boughtAt: '2026-10-05T10:00:00Z', unitPriceCents: 50 }),
    ])
    expect(months.map((m) => m.month)).toEqual(['2026-11', '2026-10'])
    expect(months[0]).toMatchObject({ totalCents: 500, unpricedCount: 1, tripCount: 2 })
    expect(months[0]!.byCategory).toEqual([
      { name: 'Laticínios', totalCents: 300 },
      { name: 'Sem categoria', totalCents: 200 },
    ])
    expect(months[0]!.byStore).toEqual([
      { name: 'Lidl', totalCents: 300 },
      { name: 'Continente', totalCents: 200 },
    ])
    expect(months[1]!.totalCents).toBe(50)
  })

  it('sem linhas devolve vazio', () => {
    expect(summarizeSpending([])).toEqual([])
  })
})
