import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { compareOffers, resolveChoice } from '../../shared/compare'
import type { Offer, Product } from '../../shared/types'
import { useAppData } from '../appData'
import { BASE_LABELS } from '../format'
import { storeColor } from '../storeColor'
import { useWrite } from '../useWrite'
import { MergeProduct } from './MergeProduct'
import { OfferActions } from './OfferActions'
import { OfferForm } from './OfferForm'
import { OfferHistory } from './OfferHistory'
import { PhotoField } from './PhotoField'
import { OfferRow } from './OfferRow'
import { ProductFields } from './ProductFields'
import { ProductIcon } from './ProductIcon'

const KIND_LABELS = { weight: 'Peso (kg)', volume: 'Volume (L)', count: 'Unidades' }

type Props = { product: Product; onBack: () => void; onOpen?: (productId: string) => void }
type Panel = 'rename' | 'details' | 'merge' | 'delete' | null

export function ProductDetail({ product, onBack, onOpen }: Props) {
  const { snapshot, mutate } = useAppData()
  const { busy, error, run, clearError } = useWrite()
  const [panel, setPanel] = useState<Panel>(null)
  const [name, setName] = useState(product.name)
  const [categoryId, setCategoryId] = useState<string | null>(product.categoryId)
  const [emoji, setEmoji] = useState<string | null>(product.emoji)
  const [form, setForm] = useState<{ offer?: Offer } | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const formRef = useRef<HTMLDivElement>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const formWasOpen = useRef(false)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    if (form) {
      formWasOpen.current = true
      formRef.current?.focus()
    } else if (formWasOpen.current) {
      formWasOpen.current = false
      const target = trigger.current?.isConnected ? trigger.current : addRef.current
      target?.focus()
    }
  }, [form])

  const productOffers = snapshot.offers.filter((offer) => offer.productId === product.id)
  const offers = compareOffers(productOffers)
  const choice = snapshot.choices.find((c) => c.productId === product.id)
  const chosenId = resolveChoice(choice, productOffers)?.id
  const categoryName = snapshot.categories.find((c) => c.id === product.categoryId)?.name
  const storeName = (id: string) => snapshot.stores.find((store) => store.id === id)?.name ?? 'Loja removida'

  const openForm = (event: MouseEvent<HTMLElement>, offer?: Offer) => {
    trigger.current = event.currentTarget
    setStatus(null)
    setForm({ offer })
  }
  const closeForm = () => setForm(null)
  const saved = (_offer: Offer, message: string) => {
    setStatus(message)
    closeForm()
  }

  const choose = (body: { kind: 'offer'; offerId: string } | { kind: 'cheapest' }) =>
    run(async () => {
      setStatus(null)
      await mutate('PUT', `/api/choices/${product.id}`, body)
    })

  const deleteOffer = async (offer: Offer) => {
    const ok = await run(async () => {
      setStatus(null)
      await mutate('DELETE', `/api/offers/${offer.id}`)
    })
    if (ok) headingRef.current?.focus()
    return ok
  }

  const rename = (event: FormEvent) => {
    event.preventDefault()
    const next = name.trim()
    if (!next) return
    void run(async () => {
      setStatus(null)
      await mutate('PATCH', `/api/products/${product.id}`, { name: next })
      setPanel(null)
      headingRef.current?.focus()
    })
  }

  const saveDetails = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => {
      setStatus(null)
      await mutate('PATCH', `/api/products/${product.id}`, { categoryId, emoji })
      setPanel(null)
      headingRef.current?.focus()
    })
  }

  const deleteProduct = async () => {
    const ok = await run(async () => {
      await mutate('DELETE', `/api/products/${product.id}`)
    })
    if (ok) onBack()
  }

  const addButton = (
    <button type="button" ref={addRef} className="button primary" onClick={(event) => openForm(event)}>
      Adicionar oferta
    </button>
  )

  return (
    <section className="screen">
      <button type="button" className="button back" onClick={onBack}>
        Voltar aos produtos
      </button>
      <h1 ref={headingRef} tabIndex={-1}>
        <ProductIcon product={product} large />
        {product.name}
      </h1>
      <p className="muted">
        Tipo de unidade: {KIND_LABELS[product.kind]}
        {categoryName && ` · Categoria: ${categoryName}`}
      </p>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {panel === 'rename' ? (
        <form className="inline-form" onSubmit={rename}>
          <label className="visually-hidden" htmlFor="rename-product">
            Novo nome do produto
          </label>
          <input id="rename-product" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
          <button type="submit" className="button primary" disabled={busy || !name.trim()}>
            Guardar
          </button>
          <button type="button" className="button" onClick={() => setPanel(null)}>
            Cancelar
          </button>
        </form>
      ) : panel === 'details' ? (
        <form className="form" onSubmit={saveDetails}>
          <PhotoField product={product} />
          <ProductFields idPrefix="detail" name={product.name} categoryId={categoryId} emoji={emoji} onCategory={setCategoryId} onEmoji={setEmoji} />
          <div className="actions">
            <button type="submit" className="button primary" disabled={busy}>
              Guardar
            </button>
            <button type="button" className="button" onClick={() => setPanel(null)}>
              Cancelar
            </button>
          </div>
        </form>
      ) : panel === 'merge' ? (
        <MergeProduct product={product} onCancel={() => setPanel(null)} onDone={(intoId) => (onOpen ? onOpen(intoId) : onBack())} />
      ) : panel === 'delete' ? (
        <div className="confirm">
          <p>Apagar {product.name}? Isto remove também as suas ofertas e as entradas na lista.</p>
          <div className="actions">
            <button type="button" className="button danger" disabled={busy} onClick={() => void deleteProduct()}>
              Confirmar apagar
            </button>
            <button type="button" className="button" autoFocus onClick={() => setPanel(null)}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <div className="actions">
          <button
            type="button"
            className="button"
            onClick={() => {
              clearError()
              setName(product.name)
              setPanel('rename')
            }}
          >
            Renomear produto
          </button>
          <button
            type="button"
            className="button"
            onClick={() => {
              clearError()
              setCategoryId(product.categoryId)
              setEmoji(product.emoji)
              setPanel('details')
            }}
          >
            Categoria e ícone
          </button>
          <button
            type="button"
            className="button"
            onClick={() => {
              clearError()
              setPanel('merge')
            }}
          >
            Juntar com outro produto…
          </button>
          <button
            type="button"
            className="button"
            onClick={() => {
              clearError()
              setPanel('delete')
            }}
          >
            Apagar produto
          </button>
        </div>
      )}

      <h2>Ofertas</h2>

      {status && (
        <p className="success" role="status">
          {status}
        </p>
      )}

      {form && (
        <div ref={formRef} tabIndex={-1} className="form-panel">
          <OfferForm
            key={form.offer?.id ?? `new-${product.id}`}
            product={product}
            offer={form.offer}
            onSaved={saved}
            onCancel={closeForm}
          />
        </div>
      )}

      {offers.length === 0 ? (
        <div className="empty-state">
          <p className="empty">Ainda sem ofertas</p>
          {addButton}
        </div>
      ) : (
        <>
          <div className="actions">{addButton}</div>
          <button
            type="button"
            className={`button choice-cheapest${choice?.kind === 'cheapest' ? ' primary' : ''}`}
            aria-pressed={choice?.kind === 'cheapest'}
            disabled={busy}
            onClick={() => void choose({ kind: 'cheapest' })}
          >
            {choice?.kind === 'cheapest' && <span aria-hidden="true">✓ </span>}A mais barata de qualquer marca
          </button>
          <ul className="offers" aria-label="Ofertas">
            {offers.map((offer) => {
              const label = `${storeName(offer.storeId)} ${offer.brand}`
              const titleId = `offer-title-${offer.id}`
              return (
                <OfferRow
                  key={offer.id}
                  offer={offer}
                  storeName={storeName(offer.storeId)}
                  kind={product.kind}
                  chosen={offer.id === chosenId}
                  titleId={titleId}
                  storeIndex={storeColor(offer.storeId).index}
                >
                  <OfferHistory offerId={offer.id} unitLabel={BASE_LABELS[product.kind]} />
                  <OfferActions
                    label={label}
                    describedBy={titleId}
                    pressed={choice?.kind === 'offer' && choice.offerId === offer.id}
                    busy={busy}
                    onChoose={() => void choose({ kind: 'offer', offerId: offer.id })}
                    onEdit={(event) => openForm(event, offer)}
                    onDelete={() => deleteOffer(offer)}
                  />
                </OfferRow>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}
