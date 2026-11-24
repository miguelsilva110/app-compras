import { normalizeName } from '../shared/names'
import type { Nutrition, Offer, Unit, UnitKind } from '../shared/types'

export const BASE_LABELS: Record<UnitKind, string> = { weight: 'kg', volume: 'L', count: 'un' }

const UNIT_LABELS: Record<Unit, string> = { g: 'g', kg: 'kg', ml: 'ml', l: 'L', un: 'un' }

export const NUTRITION_ROWS: { key: keyof Nutrition; label: string; unit: string }[] = [
  { key: 'energyKcal', label: 'Energia', unit: 'kcal' },
  { key: 'fat', label: 'Lípidos', unit: 'g' },
  { key: 'saturates', label: 'Saturados', unit: 'g' },
  { key: 'carbs', label: 'Hidratos de carbono', unit: 'g' },
  { key: 'sugars', label: 'Açúcares', unit: 'g' },
  { key: 'fibre', label: 'Fibra', unit: 'g' },
  { key: 'protein', label: 'Proteína', unit: 'g' },
  { key: 'salt', label: 'Sal', unit: 'g' },
]

const dateFormat = new Intl.DateTimeFormat('pt-PT', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Europe/Lisbon',
})

export const formatDate = (iso: string) => dateFormat.format(new Date(iso))

export const formatNumber = (value: number) => String(value).replace('.', ',')

export function formatPackSize(offer: Offer): string | null {
  if (offer.packQty === null || offer.packUnit === null) return null
  return `${formatNumber(offer.packQty)} ${UNIT_LABELS[offer.packUnit]}`
}

export const normalizeText = normalizeName

export function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Ocorreu um erro. Tente novamente.'
}

export const centsToText = (cents: number) => `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, '0')}`
