import { useEffect, useRef, useState } from 'react'
import { compareOffers, resolveChoice } from '../../shared/compare'
import { normalizeBrand } from '../../shared/units'
import { useAppData } from '../appData'
import { ProductIcon } from '../components/ProductIcon'
import { NutritionCompare } from '../components/NutritionCompare'
import { OfferRow } from '../components/OfferRow'
import { ProductSearchList } from '../components/ProductSearchList'
import { priceBars } from '../priceBars'
import { storeColor } from '../storeColor'

type Mode = 'any' | 'same'
type View = 'price' | 'nutrition'

export function CompareScreen() {
  const { snapshot } = useAppData()
  const [productId, setProductId] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>('any')
  const [view, setView] = useState<View>('price')
  const [pickedBrand, setPickedBrand] = useState<string | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const wasSelected = useRef(false)

  const product = productId === null ? undefined : snapshot.products.find((p) => p.id === productId)

  useEffect(() => {
    if (product) wasSelected.current = true
    else if (wasSelected.current) {
      wasSelected.current = false
      headingRef.current?.focus()
    }
  }, [product])

  if (!product) {
    return (
      <section className="screen">
        <h1 ref={headingRef} tabIndex={-1}>
          Comparar
        </h1>
        <p className="muted">Escolha um produto para comparar os preços.</p>
        <ProductSearchList
          products={snapshot.products}
          onSelect={(selected) => {
            setProductId(selected.id)
            setMode('any')
            setPickedBrand(null)
          }}
        />
      </section>
    )
  }

  const productOffers = snapshot.offers.filter((offer) => offer.productId === product.id)
  const chosen = resolveChoice(
    snapshot.choices.find((choice) => choice.productId === product.id),
    productOffers,
  )

  const brands: string[] = []
  for (const offer of compareOffers(productOffers)) {
    if (!brands.some((brand) => normalizeBrand(brand) === normalizeBrand(offer.brand))) brands.push(offer.brand)
  }
  const cheapestBrand = brands[0]
  brands.sort((a, b) => a.localeCompare(b, 'pt'))
  const pickedStillExists = pickedBrand !== null && brands.some((b) => normalizeBrand(b) === normalizeBrand(pickedBrand))
  const brand = pickedStillExists ? pickedBrand : (chosen?.brand ?? cheapestBrand)

  const offers = compareOffers(productOffers, { brand: mode === 'same' ? brand : undefined })
  const bars = priceBars(offers.map((offer) => offer.pricePerBaseCents))
  const storeName = (id: string) => snapshot.stores.find((store) => store.id === id)?.name ?? 'Loja removida'

  return (
    <section className="screen">
      <h1 ref={headingRef} tabIndex={-1} className="visually-hidden">
        Comparar
      </h1>
      <div className="compare-head">
        <h2 className="compare-product">
          <ProductIcon product={product} />
          {product.name}
        </h2>
        <button type="button" className="button sm" onClick={() => setProductId(null)}>
          Mudar de produto
        </button>
      </div>

      {productOffers.length === 0 ? (
        <p className="empty">Ainda sem ofertas</p>
      ) : (
        <>
          <div className="segmented compact" role="group" aria-label="O que comparar">
            <button type="button" aria-pressed={view === 'price'} onClick={() => setView('price')}>
              Preço
            </button>
            <button type="button" aria-pressed={view === 'nutrition'} onClick={() => setView('nutrition')}>
              Nutrição
            </button>
          </div>

          <div className="segmented compact" role="group" aria-label="Que ofertas comparar">
            <button type="button" aria-pressed={mode === 'any'} onClick={() => setMode('any')}>
              Qualquer marca
            </button>
            <button type="button" aria-pressed={mode === 'same'} onClick={() => setMode('same')}>
              Mesma marca
            </button>
          </div>

          {mode === 'same' && (
            <div className="field">
              <label htmlFor="compare-brand">Marca</label>
              <select
                id="compare-brand"
                value={brands.find((b) => normalizeBrand(b) === normalizeBrand(brand ?? '')) ?? ''}
                onChange={(event) => setPickedBrand(event.target.value)}
              >
                {brands.map((name) => (
                  <option key={normalizeBrand(name)} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {view === 'nutrition' ? (
            <NutritionCompare offers={offers} storeName={storeName} />
          ) : (
          <ul className="offers" aria-label="Ofertas">
            {offers.map((offer, index) => (
              <OfferRow
                key={offer.id}
                offer={offer}
                storeName={storeName(offer.storeId)}
                kind={product.kind}
                cheapest={index === 0}
                chosen={offer.id === chosen?.id}
                bar={bars[index]}
                storeIndex={storeColor(offer.storeId).index}
              />
            ))}
          </ul>
          )}
        </>
      )}
    </section>
  )
}
