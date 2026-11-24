import { useEffect, useState, type CSSProperties } from 'react'
import { groupList, groupListByCategory } from '../../shared/compare'
import { discountScenarios } from '../../shared/discount'
import type { Product } from '../../shared/types'
import { formatEuro } from '../../shared/units'
import { useAppData } from '../appData'
import { DiscountScenarios } from '../components/DiscountScenarios'
import { AddToList } from '../components/AddToList'
import { SuggestionsPanel } from '../components/SuggestionsPanel'
import { ListItemRow, type ListEntry } from '../components/ListItemRow'
import { centsToText } from '../format'
import { storeColor } from '../storeColor'
import { useWrite } from '../useWrite'

const GROUP_BY_KEY = 'app-compras.listGroupBy'
type GroupBy = 'store' | 'category'

function readGroupBy(): GroupBy {
  try {
    return localStorage.getItem(GROUP_BY_KEY) === 'category' ? 'category' : 'store'
  } catch {
    return 'store'
  }
}

type Props = { onOpenProduct: (productId: string) => void; onSignedOut?: () => void }

type Estimate = { cents: number; priced: number; unpriced: number }

function estimate(entries: ListEntry[]): Estimate {
  const result: Estimate = { cents: 0, priced: 0, unpriced: 0 }
  for (const { item, offer } of entries) {
    if (item.bought) continue
    if (offer && offer.priceMode === 'pack') {
      result.cents += offer.priceCents * item.qty
      result.priced += 1
    } else result.unpriced += 1
  }
  return result
}

export function ListScreen({ onOpenProduct, onSignedOut = () => {} }: Props) {
  const { snapshot, currentStoreId, setCurrentStoreId, mutate } = useAppData()
  const { busy, error, run } = useWrite()
  const [groupBy, setGroupByState] = useState<GroupBy>(readGroupBy)
  const [saved, setSaved] = useState<string | null>(null)
  const [suggesting, setSuggesting] = useState(false)
  const [undoTrip, setUndoTrip] = useState<string | null>(null)

  useEffect(() => {
    if (!undoTrip) return
    const timer = setTimeout(() => setUndoTrip(null), 15_000)
    return () => clearTimeout(timer)
  }, [undoTrip])

  const groups = groupList(snapshot, currentStoreId).map((group) => ({
    ...group,
    items: [...group.items].sort((a, b) => Number(a.item.bought) - Number(b.item.bought)),
  }))
  const categoryGroups = groupBy === 'category' ? groupListByCategory(snapshot, currentStoreId) : []
  const entries = groups.flatMap((group) => group.items)
  const anyBought = entries.some(({ item }) => item.bought)
  const total = estimate(entries)
  const listedIds = new Set(snapshot.listItems.map((item) => item.productId))

  const setGroupBy = (next: GroupBy) => {
    setGroupByState(next)
    try {
      localStorage.setItem(GROUP_BY_KEY, next)
    } catch {
      // sem armazenamento: a escolha vale só nesta sessão
    }
  }

  const storeNames = new Map(snapshot.stores.map((store) => [store.id, store.name]))

  const write = (action: () => Promise<unknown>) => {
    if (busy) return Promise.resolve(false)
    setSaved(null)
    setUndoTrip(null)
    return run(async () => {
      await action()
    })
  }

  const confirmPrice = (entry: ListEntry) => {
    const { offer } = entry
    if (!offer || currentStoreId === null || offer.storeId !== currentStoreId) return undefined
    return () =>
      void write(() =>
        mutate('POST', '/api/offers', {
          productId: offer.productId,
          storeId: offer.storeId,
          brand: offer.brand,
          priceMode: offer.priceMode,
          price: centsToText(offer.priceCents),
          ...(offer.priceMode === 'pack' && { packQty: offer.packQty, packUnit: offer.packUnit }),
        }),
      )
  }

  const addProduct = (product: Product) => write(() => mutate('POST', '/api/list', { productId: product.id, qty: 1 }))

  return (
    <section className="screen list-screen" aria-busy={busy}>
      <h1>Lista</h1>

      <div className="field store-select">
        <label htmlFor="current-store">Estou em:</label>
        <select id="current-store" value={currentStoreId ?? ''} onChange={(event) => setCurrentStoreId(event.target.value || null)}>
          <option value="">Nenhuma</option>
          {snapshot.stores.map((store) => (
            <option key={store.id} value={store.id}>
              {store.name}
            </option>
          ))}
        </select>
      </div>

      <div className="field group-by" role="group" aria-label="Agrupar por">
        <span className="field-label">Agrupar por:</span>
        {(['store', 'category'] as const).map((option) => (
          <button key={option} type="button" className={`button${groupBy === option ? ' primary' : ''}`} aria-pressed={groupBy === option} onClick={() => setGroupBy(option)}>
            {option === 'store' ? 'Loja' : 'Categoria'}
          </button>
        ))}
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {groups.length === 0 ? (
        <div className="empty-state">
          <p>
            <strong>A lista está vazia</strong>
          </p>
          <p className="muted">Pesquise um produto abaixo para o adicionar.</p>
        </div>
      ) : groupBy === 'category' ? (
        categoryGroups.map((group) => {
          const headingId = `group-cat-${group.categoryId ?? 'none'}`
          return (
            <section key={headingId} className="list-group" aria-labelledby={headingId}>
              <h2 id={headingId}>{group.categoryName}</h2>
              <ul className="rows list-items">
                {group.items.map((entry) => (
                  <ListItemRow
                    key={entry.item.id}
                    entry={entry}
                    storeName={entry.offer ? (storeNames.get(entry.offer.storeId) ?? null) : null}
                    onToggle={() => void write(() => mutate('PATCH', `/api/list/${entry.item.id}`, { bought: !entry.item.bought }))}
                    onQty={(qty) => void write(() => mutate('PATCH', `/api/list/${entry.item.id}`, { qty }))}
                    onRemove={() => void write(() => mutate('DELETE', `/api/list/${entry.item.id}`))}
                    onChooseOffer={() => onOpenProduct(entry.product.id)}
                    onConfirmPrice={confirmPrice(entry)}
                  />
                ))}
              </ul>
            </section>
          )
        })
      ) : (
        groups.map((group) => {
          const headingId = `group-${group.storeId ?? 'none'}`
          const here = group.storeId !== null && group.storeId === currentStoreId
          const style = group.storeId === null ? undefined : ({ '--store': `var(--store-${storeColor(group.storeId).index})` } as CSSProperties)
          const subtotal = estimate(group.items)
          return (
            <section key={headingId} className={`list-group${here ? ' here' : ''}`} style={style} aria-labelledby={headingId}>
              <h2 id={headingId}>{here ? `${group.storeName} (aqui)` : group.storeName}</h2>
              {subtotal.priced > 0 && <p className="num group-subtotal">{`Subtotal ${formatEuro(subtotal.cents)}`}</p>}
              <ul className="rows list-items">
                {group.items.map((entry) => (
                  <ListItemRow
                    key={entry.item.id}
                    entry={entry}
                    onToggle={() => void write(() => mutate('PATCH', `/api/list/${entry.item.id}`, { bought: !entry.item.bought }))}
                    onQty={(qty) => void write(() => mutate('PATCH', `/api/list/${entry.item.id}`, { qty }))}
                    onRemove={() => void write(() => mutate('DELETE', `/api/list/${entry.item.id}`))}
                    onChooseOffer={() => onOpenProduct(entry.product.id)}
                    onConfirmPrice={confirmPrice(entry)}
                  />
                ))}
              </ul>
            </section>
          )
        })
      )}

      {saved && (
        <div className="undo-row">
          <p className="success" role="status">
            {saved}
          </p>
          {undoTrip && (
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await mutate('POST', `/api/purchases/trips/${undoTrip}/restore`, { bought: true })
                  setUndoTrip(null)
                  setSaved(null)
                })
              }
            >
              Desfazer
            </button>
          )}
        </div>
      )}

      {entries.length > 0 && (
        <button
          type="button"
          className="button clear-bought"
          disabled={busy || !anyBought}
          onClick={() =>
            void write(async () => {
              const result = await mutate<{ tripId: string }>('POST', '/api/list/checkout', currentStoreId ? { storeId: currentStoreId } : {})
              setSaved('Compras guardadas')
              setUndoTrip(result?.tripId ?? null)
            })
          }
        >
          Concluir compras
        </button>
      )}

      {suggesting ? (
        <SuggestionsPanel onClose={() => setSuggesting(false)} onSignedOut={onSignedOut} />
      ) : (
        <button type="button" className="button" onClick={() => setSuggesting(true)}>
          Sugestões de compras
        </button>
      )}

      <AddToList products={snapshot.products} listedIds={listedIds} onAdd={addProduct} />

      <DiscountScenarios scenarios={discountScenarios(snapshot, currentStoreId)} />

      {total.priced + total.unpriced > 0 && (
        <footer className="list-footer">
          <p className="visually-hidden">{`Total estimado: ${formatEuro(total.cents)}${total.unpriced > 0 ? `, mais ${total.unpriced} sem preço` : ''}`}</p>
          <p className="list-total" aria-hidden="true">
            <span>{total.unpriced > 0 ? `Total (${total.priced} com preço)` : 'Total estimado'}</span>
            <span className="num list-total-amount">{formatEuro(total.cents)}</span>
          </p>
          {total.unpriced > 0 && <p className="muted list-total-note">{`${total.unpriced} sem preço de embalagem, não incluídos`}</p>}
        </footer>
      )}
    </section>
  )
}
