import { useId, useRef, useState, type FormEvent } from 'react'
import type { Nutrition, Offer, Product, Unit, UnitKind } from '../../shared/types'
import { formatEuro, isUnitCompatible, normalizeBrand, parsePriceInput, pricePerBase, toBaseQty } from '../../shared/units'
import { UnauthorizedError, api } from '../api'
import { THUMBNAIL_SIDE, photoToBase64, type PhotoData } from '../photo'
import { useAppData } from '../appData'
import { BarcodeField, type BarcodeProduct } from './BarcodeField'
import { centsToText } from '../format'

type Props = {
  product: Product
  offer?: Offer
  onSaved: (offer: Offer, message: string) => void
  onCancel: () => void
}

type Mode = 'pack' | 'per_base' | 'unit'

const UNITS: Unit[] = ['g', 'kg', 'ml', 'l', 'un']
const UNIT_LABELS: Record<Unit, string> = { g: 'g', kg: 'kg', ml: 'ml', l: 'L', un: 'un' }
const BASE_LABELS: Record<UnitKind, string> = { weight: 'kg', volume: 'L', count: 'un' }
const DEFAULT_UNITS: Record<UnitKind, Unit> = { weight: 'g', volume: 'ml', count: 'un' }

const NUTRITION_FIELDS: { key: keyof Nutrition; label: string }[] = [
  { key: 'energyKcal', label: 'Energia (kcal)' },
  { key: 'fat', label: 'Lípidos' },
  { key: 'saturates', label: 'Saturados' },
  { key: 'carbs', label: 'Hidratos de carbono' },
  { key: 'sugars', label: 'Açúcares' },
  { key: 'fibre', label: 'Fibra' },
  { key: 'protein', label: 'Proteína' },
  { key: 'salt', label: 'Sal' },
]

const NUMBER_TEXT = /^\d+(?:[.,]\d+)?$/
const QUALITY_VALUES = [1, 2, 3, 4, 5]

const toNumber = (text: string) => Number(text.trim().replace(',', '.'))
const numberToText = (value: number) => String(value).replace('.', ',')

function initialMode(product: Product, offer?: Offer): Mode {
  if (!offer) return 'pack'
  if (product.kind === 'count' && (offer.priceMode === 'per_base' || (offer.packQty === 1 && offer.packUnit === 'un'))) {
    return 'unit'
  }
  return offer.priceMode === 'per_base' ? 'per_base' : 'pack'
}

function initialNutrition(offer?: Offer): Record<string, string> {
  const values: Record<string, string> = {}
  for (const { key } of NUTRITION_FIELDS) {
    const value = offer?.nutrition?.[key]
    values[key] = value === undefined ? '' : numberToText(value)
  }
  return values
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Ocorreu um erro. Tente novamente.'
}

export function OfferForm({ product, offer, onSaved, onCancel }: Props) {
  const { snapshot, currentStoreId, mutate } = useAppData()
  const uid = useId()
  const id = (name: string) => `${uid}-${name}`

  const kind = product.kind
  const baseLabel = BASE_LABELS[kind]
  const units = UNITS.filter((unit) => isUnitCompatible(kind, unit))

  const [storeId, setStoreId] = useState(offer?.storeId ?? currentStoreId ?? '')
  const [brand, setBrand] = useState(offer?.brand ?? '')
  const [mode, setMode] = useState<Mode>(() => initialMode(product, offer))
  const [price, setPrice] = useState(offer ? centsToText(offer.priceCents) : '')
  const [qty, setQty] = useState(offer?.packQty != null && !(initialMode(product, offer) === 'unit') ? numberToText(offer.packQty) : '')
  const [unit, setUnit] = useState<Unit>(offer?.packUnit && units.includes(offer.packUnit) ? offer.packUnit : DEFAULT_UNITS[kind])
  const [quality, setQuality] = useState<number | null>(offer?.quality ?? null)
  const [notes, setNotes] = useState(offer?.notes ?? '')
  const [nutrition, setNutrition] = useState(() => initialNutrition(offer))
  const [detailsOpen, setDetailsOpen] = useState(Boolean(offer && (offer.notes || offer.nutrition)))

  const [showErrors, setShowErrors] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const submitting = useRef(false)
  const [thumb, setThumb] = useState<PhotoData | null>(null)
  const [useAsProductPhoto, setUseAsProductPhoto] = useState(false)
  const [reading, setReading] = useState(false)
  const [aiNote, setAiNote] = useState<string | null>(null)

  const brands: string[] = []
  const seen = new Set<string>()
  for (const other of snapshot.offers) {
    if (other.productId !== product.id) continue
    const key = normalizeBrand(other.brand)
    if (seen.has(key)) continue
    seen.add(key)
    brands.push(other.brand)
  }

  const priceCents = parsePriceInput(price)
  const packQty = mode === 'unit' ? 1 : NUMBER_TEXT.test(qty.trim()) ? toNumber(qty) : null
  const packUnit: Unit = mode === 'unit' ? 'un' : unit
  const perBaseCents =
    priceCents === null
      ? null
      : mode === 'pack' || mode === 'unit'
        ? packQty !== null && packQty > 0
          ? pricePerBase(priceCents, packQty, packUnit)
          : null
        : priceCents

  const packQtyBase = mode === 'per_base' ? 0 : packQty !== null && packQty > 0 ? toBaseQty(packQty, packUnit) : null
  const brandNorm = normalizeBrand(brand)
  const existing =
    offer || !brandNorm || packQtyBase === null
      ? undefined
      : snapshot.offers.find(
          (other) =>
            other.productId === product.id &&
            other.storeId === storeId &&
            normalizeBrand(other.brand) === brandNorm &&
            (other.packQty !== null && other.packUnit !== null ? toBaseQty(other.packQty, other.packUnit) : 0) === packQtyBase,
        )

  const nutritionErrors: Record<string, string> = {}
  for (const { key, label } of NUTRITION_FIELDS) {
    const text = nutrition[key]?.trim() ?? ''
    if (text && !NUMBER_TEXT.test(text)) nutritionErrors[key] = `${label}: escreva um número, por exemplo 7,5.`
  }

  const errors = {
    store: storeId && snapshot.stores.some((store) => store.id === storeId) ? null : 'Escolha a loja.',
    brand: brand.trim() ? null : 'Indique a marca.',
    price: priceCents === null ? 'Preço inválido. Escreva, por exemplo, 1,99.' : null,
    qty: mode === 'pack' && (packQty === null || packQty <= 0) ? 'Indique um tamanho válido, por exemplo 500.' : null,
  }
  const hasErrors = Object.values(errors).some(Boolean) || Object.keys(nutritionErrors).length > 0
  const shown = (message: string | null) => (showErrors ? message : null)

  const priceLabel =
    mode === 'per_base' ? `Preço por ${baseLabel}` : mode === 'unit' ? 'Preço por unidade' : 'Preço da embalagem'

  function describedBy(...ids: (string | null)[]) {
    const list = ids.filter(Boolean).join(' ')
    return list || undefined
  }

  function buildBody() {
    const body: Record<string, unknown> = {
      productId: product.id,
      storeId,
      brand: brand.trim(),
      priceMode: mode === 'per_base' ? 'per_base' : 'pack',
      price: price.trim(),
    }
    if (offer || notes.trim()) body.notes = notes.trim()
    if (mode !== 'per_base') {
      body.packQty = packQty
      body.packUnit = packUnit
    }
    if (quality !== null) body.quality = quality
    const values: Nutrition = {}
    for (const { key } of NUTRITION_FIELDS) {
      const text = nutrition[key]?.trim() ?? ''
      if (text) values[key] = toNumber(text)
    }
    if (Object.keys(values).length > 0) body.nutrition = values
    return body
  }

  function applyExtracted(result: {
    brand?: string
    price?: string
    packQty?: number | null
    packUnit?: Unit | null
    nutrition?: Nutrition | null
  }): number {
    let filled = 0
    if (result.brand && !brand.trim()) {
      setBrand(result.brand)
      filled++
    }
    if (result.price) {
      setPrice(result.price)
      filled++
    }
    if (result.packQty != null && result.packUnit && units.includes(result.packUnit) && mode !== 'per_base') {
      if (mode === 'unit') setMode('pack')
      setQty(numberToText(result.packQty))
      setUnit(result.packUnit)
      filled++
    }
    if (result.nutrition && Object.keys(result.nutrition).length > 0) {
      const next = { ...nutrition }
      for (const { key } of NUTRITION_FIELDS) {
        const value = result.nutrition[key]
        if (value !== undefined) next[key] = numberToText(value)
      }
      setNutrition(next)
      setDetailsOpen(true)
      filled++
    }
    return filled
  }

  async function readPhoto(file: File | undefined) {
    if (!file) return
    setReading(true)
    setAiNote(null)
    setFailure(null)
    try {
      const photo = await photoToBase64(file)
      if (!product.photoVersion) {
        setThumb(await photoToBase64(file, THUMBNAIL_SIDE))
        setUseAsProductPhoto(false)
      }
      const result = await api.send<{
        brand?: string
        price?: string
        packQty?: number
        packUnit?: Unit
        nutrition?: Nutrition
      }>('POST', '/api/ai/extract', photo, 60_000)
      const filled = applyExtracted(result)
      setAiNote(filled > 0 ? 'Campos preenchidos pela IA. Confirme os valores antes de guardar.' : 'A IA não encontrou dados nesta foto.')
    } catch (error) {
      if (!(error instanceof UnauthorizedError)) setFailure(errorMessage(error))
    } finally {
      setReading(false)
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (submitting.current) return
    setDone(null)
    setFailure(null)
    if (hasErrors) {
      setShowErrors(true)
      if (Object.keys(nutritionErrors).length > 0) setDetailsOpen(true)
      return
    }
    submitting.current = true
    setSaving(true)
    try {
      const body = buildBody()
      let saved: Offer
      let message = 'Oferta atualizada'
      if (offer) {
        saved = await mutate<Offer>('PATCH', `/api/offers/${offer.id}`, body)
      } else {
        const result = await mutate<{ offer: Offer; created: boolean }>('POST', '/api/offers', body)
        saved = result.offer
        if (result.created) message = 'Oferta criada'
      }
      if (useAsProductPhoto && thumb && !product.photoVersion) {
        try {
          await mutate('PUT', `/api/products/${product.id}/photo`, thumb)
        } catch {
          // a oferta já está guardada; a foto do produto pode ser adicionada depois
        }
      }
      setDone(message)
      onSaved(saved, message)
    } catch (error) {
      if (!(error instanceof UnauthorizedError)) setFailure(errorMessage(error))
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  const storeError = shown(errors.store)
  const brandError = shown(errors.brand)
  const priceError = shown(errors.price)
  const qtyError = shown(errors.qty)

  return (
    <form className="form" onSubmit={(event) => void submit(event)} noValidate>
      <h2>{product.name}</h2>

      <BarcodeField onFound={(found) => applyExtracted(found)} />

      <div className="field">
        <label className="button photo-button" htmlFor={id('photo')} aria-disabled={reading}>
          {reading ? 'A ler a foto…' : 'Preencher com foto (IA)'}
        </label>
        <input
          id={id('photo')}
          className="visually-hidden"
          type="file"
          accept="image/*"
          capture="environment"
          disabled={reading}
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            void readPhoto(file)
          }}
        />
        {aiNote && (
          <p className="notice" role="status">
            {aiNote}
          </p>
        )}
        {thumb && !product.photoVersion && (
          <label className="choice">
            <input type="checkbox" checked={useAsProductPhoto} onChange={(event) => setUseAsProductPhoto(event.target.checked)} />
            Usar também como foto do produto
          </label>
        )}
      </div>

      <div className="field">
        <label htmlFor={id('store')}>Loja</label>
        <select
          id={id('store')}
          value={storeId}
          aria-invalid={storeError ? true : undefined}
          aria-describedby={describedBy(storeError ? id('store-error') : null)}
          onChange={(event) => setStoreId(event.target.value)}
        >
          <option value="">Escolha a loja</option>
          {snapshot.stores.map((store) => (
            <option key={store.id} value={store.id}>
              {store.name}
            </option>
          ))}
        </select>
        {storeError && (
          <p id={id('store-error')} className="field-error" role="alert">
            {storeError}
          </p>
        )}
      </div>

      <div className="field">
        <label htmlFor={id('brand')}>Marca</label>
        <input
          id={id('brand')}
          value={brand}
          maxLength={80}
          list={id('brands')}
          autoComplete="off"
          aria-invalid={brandError ? true : undefined}
          aria-describedby={describedBy(brandError ? id('brand-error') : null)}
          onChange={(event) => setBrand(event.target.value)}
        />
        <datalist id={id('brands')}>
          {brands.map((name) => (
            <option key={normalizeBrand(name)} value={name} />
          ))}
        </datalist>
        {brandError && (
          <p id={id('brand-error')} className="field-error" role="alert">
            {brandError}
          </p>
        )}
      </div>

      <fieldset className="field choice-group">
        <legend>Como indica o preço?</legend>
        <label className="choice">
          <input type="radio" name={id('mode')} checked={mode === 'pack'} onChange={() => setMode('pack')} />
          Preço e embalagem
        </label>
        {kind !== 'count' && (
          <label className="choice">
            <input type="radio" name={id('mode')} checked={mode === 'per_base'} onChange={() => setMode('per_base')} />
            Preço por {baseLabel}
          </label>
        )}
        {kind === 'count' && (
          <label className="choice">
            <input type="radio" name={id('mode')} checked={mode === 'unit'} onChange={() => setMode('unit')} />
            Preço por unidade
          </label>
        )}
      </fieldset>

      <div className="field">
        <label htmlFor={id('price')}>{priceLabel}</label>
        <input
          id={id('price')}
          value={price}
          inputMode="decimal"
          autoComplete="off"
          placeholder="1,99"
          aria-invalid={priceError ? true : undefined}
          aria-describedby={describedBy(priceError ? id('price-error') : null, id('unit-price'))}
          onChange={(event) => setPrice(event.target.value)}
        />
        {priceError && (
          <p id={id('price-error')} className="field-error" role="alert">
            {priceError}
          </p>
        )}
      </div>

      {mode === 'pack' && (
        <div className="field-row">
          <div className="field">
            <label htmlFor={id('qty')}>Tamanho</label>
            <input
              id={id('qty')}
              value={qty}
              inputMode="decimal"
              autoComplete="off"
              placeholder="500"
              aria-invalid={qtyError ? true : undefined}
              aria-describedby={describedBy(qtyError ? id('qty-error') : null)}
              onChange={(event) => setQty(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor={id('unit')}>Unidade</label>
            <select id={id('unit')} value={unit} onChange={(event) => setUnit(event.target.value as Unit)}>
              {units.map((option) => (
                <option key={option} value={option}>
                  {UNIT_LABELS[option]}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      {qtyError && (
        <p id={id('qty-error')} className="field-error" role="alert">
          {qtyError}
        </p>
      )}

      <p id={id('unit-price')} className="unit-price" aria-live="polite">
        {perBaseCents === null ? (
          <span className="muted">
            {mode === 'per_base' ? `Escreva o preço para ver o preço por ${baseLabel}.` : `Escreva o preço e o tamanho para ver o preço por ${baseLabel}.`}
          </span>
        ) : (
          <>
            <span className="muted">Preço por {baseLabel}: </span>
            <strong className="num">{`${formatEuro(perBaseCents)}/${baseLabel}`}</strong>
          </>
        )}
      </p>

      <fieldset className="field choice-group">
        <legend>Qualidade (opcional)</legend>
        <div className="quality-buttons">
          {QUALITY_VALUES.map((value) => (
            <button
              key={value}
              type="button"
              className="quality-button"
              aria-label={`${value} de 5`}
              aria-pressed={quality === value}
              onClick={() => setQuality(quality === value ? null : value)}
            >
              {value}
            </button>
          ))}
        </div>
        <p className="muted hint">Toque outra vez no valor escolhido para limpar.</p>
      </fieldset>

      <details className="details" open={detailsOpen} onToggle={(event) => setDetailsOpen(event.currentTarget.open)}>
        <summary>Mais detalhes</summary>

        <div className="field">
          <label htmlFor={id('notes')}>Observações</label>
          <textarea
            id={id('notes')}
            value={notes}
            maxLength={500}
            rows={3}
            onChange={(event) => setNotes(event.target.value)}
          />
        </div>

        <fieldset className="field choice-group">
          <legend>Nutrição por 100 g/ml</legend>
          <div className="field-row">
            {NUTRITION_FIELDS.map(({ key, label }) => {
              const message = shown(nutritionErrors[key] ?? null)
              return (
                <div className="field" key={key}>
                  <label htmlFor={id(key)}>{label}</label>
                  <input
                    id={id(key)}
                    value={nutrition[key] ?? ''}
                    inputMode="decimal"
                    autoComplete="off"
                    aria-invalid={message ? true : undefined}
                    aria-describedby={describedBy(message ? id(`${key}-error`) : null)}
                    onChange={(event) => setNutrition({ ...nutrition, [key]: event.target.value })}
                  />
                  {message && (
                    <p id={id(`${key}-error`)} className="field-error" role="alert">
                      {message}
                    </p>
                  )}
                </div>
              )
            })}
          </div>
        </fieldset>
      </details>

      {existing && (
        <p className="notice" role="status">
          Já existe esta oferta (preço atual {formatEuro(existing.priceCents)}). Gravar atualiza o preço.
        </p>
      )}
      {failure && (
        <p className="error" role="alert">
          {failure}
        </p>
      )}
      {done && (
        <p className="success" role="status">
          {done}
        </p>
      )}

      <div className="actions">
        <button type="submit" className="button primary" disabled={saving}>
          {saving ? 'A guardar…' : 'Guardar'}
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  )
}
