import type { Unit, UnitKind } from './types'

const UNIT_KINDS: Record<Unit, UnitKind> = {
  g: 'weight',
  kg: 'weight',
  ml: 'volume',
  l: 'volume',
  un: 'count',
}

const UNITS_PER_BASE: Record<Unit, number> = {
  g: 1000,
  kg: 1,
  ml: 1000,
  l: 1,
  un: 1,
}

const MAX_PRICE_CENTS = 10_000_000

export function unitKind(unit: Unit): UnitKind {
  return UNIT_KINDS[unit]
}

export function isUnitCompatible(productKind: UnitKind, unit: Unit): boolean {
  return UNIT_KINDS[unit] === productKind
}

export function toBaseQty(qty: number, unit: Unit): number {
  return qty / UNITS_PER_BASE[unit]
}

export function pricePerBase(priceCents: number, qty: number, unit: Unit): number {
  if (!Number.isFinite(qty) || qty <= 0) {
    throw new Error('Quantity must be a positive number')
  }
  return (priceCents * UNITS_PER_BASE[unit]) / qty
}

export function parsePriceInput(text: string): number | null {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(text.trim())
  if (!match) return null
  const euros = Number(match[1])
  const decimals = Number((match[2] ?? '').padEnd(2, '0'))
  const cents = euros * 100 + decimals
  if (cents <= 0 || cents >= MAX_PRICE_CENTS) return null
  return cents
}

export function formatEuro(cents: number): string {
  const whole = Math.round(cents)
  const euros = Math.floor(whole / 100)
  const rest = String(whole - euros * 100).padStart(2, '0')
  return `${euros},${rest} €`
}

export function normalizeBrand(brand: string): string {
  return brand.trim().toLowerCase()
}
