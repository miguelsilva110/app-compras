import type { CSSProperties } from 'react'
import { groupList } from '../../shared/compare'
import type { Product } from '../../shared/types'
import { formatEuro } from '../../shared/units'
import { useAppData } from '../appData'
import { AddToList } from '../components/AddToList'
import { ListItemRow, type ListEntry } from '../components/ListItemRow'
import { storeColor } from '../storeColor'
import { useWrite } from '../useWrite'

type Props = { onOpenProduct: (productId: string) => void }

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

export function ListScreen({ onOpenProduct }: Props) {
  const { snapshot, currentStoreId, setCurrentStoreId, mutate } = useAppData()
  const { busy, error, run } = useWrite()

  const groups = groupList(snapshot, currentStoreId).map((group) => ({
    ...group,
    items: [...group.items].sort((a, b) => Number(a.item.bought) - Number(b.item.bought)),
  }))
  const entries = groups.flatMap((group) => group.items)
  const anyBought = entries.some(({ item }) => item.bought)
  const total = estimate(entries)
  const listedIds = new Set(snapshot.listItems.map((item) => item.productId))

  const write = (action: () => Promise<unknown>) => {
    if (busy) return Promise.resolve(false)
    return run(async () => {
      await action()
    })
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
                  />
                ))}
              </ul>
            </section>
          )
        })
      )}

      {anyBought && (
        <button type="button" className="button clear-bought" onClick={() => void write(() => mutate('DELETE', '/api/list/bought'))}>
          Limpar comprados
        </button>
      )}

      <AddToList products={snapshot.products} listedIds={listedIds} onAdd={addProduct} />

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
