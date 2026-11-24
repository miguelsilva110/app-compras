import { useState } from 'react'
import type { Product } from '../../shared/types'
import { useAppData } from '../appData'
import { useWrite } from '../useWrite'

type Props = { product: Product; onDone: (intoId: string) => void; onCancel: () => void }

export function MergeProduct({ product, onDone, onCancel }: Props) {
  const { snapshot, mutate } = useAppData()
  const { busy, error, run } = useWrite()
  const candidates = snapshot.products
    .filter((p) => p.id !== product.id && p.kind === product.kind)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt'))
  const [intoId, setIntoId] = useState('')
  const target = candidates.find((p) => p.id === intoId)

  if (candidates.length === 0) {
    return (
      <div className="confirm">
        <p>Não há outro produto do mesmo tipo.</p>
        <button type="button" className="button" onClick={onCancel}>
          Fechar
        </button>
      </div>
    )
  }

  const offers = snapshot.offers.filter((o) => o.productId === product.id).length
  const items = snapshot.listItems.filter((i) => i.productId === product.id).length

  const confirm = async () => {
    const ok = await run(async () => {
      await mutate('POST', `/api/products/${product.id}/merge`, { intoId })
    })
    if (ok) onDone(intoId)
  }

  return (
    <div className="confirm">
      <div className="field">
        <label htmlFor="merge-target">Juntar {product.name} com</label>
        <select id="merge-target" value={intoId} onChange={(event) => setIntoId(event.target.value)}>
          <option value="">Escolha um produto</option>
          {candidates.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      {target && (
        <p>
          {`${offers} ${offers === 1 ? 'oferta' : 'ofertas'} e ${items} ${items === 1 ? 'item da lista passam' : 'itens da lista passam'} para ${target.name}. ${product.name} é apagado. Ofertas iguais fundem-se e fica a mais recente.`}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="button danger" disabled={busy || !target} onClick={() => void confirm()}>
          Confirmar juntar
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </div>
  )
}
