import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Product, UnitKind } from '../../shared/types'
import { useAppData } from '../appData'
import { ProductDetail } from '../components/ProductDetail'
import { ProductSearchList } from '../components/ProductSearchList'
import { useWrite } from '../useWrite'

const KIND_OPTIONS: { kind: UnitKind; label: string }[] = [
  { kind: 'weight', label: 'Peso (kg)' },
  { kind: 'volume', label: 'Volume (L)' },
  { kind: 'count', label: 'Unidades' },
]

type Props = { initialProductId?: string | null }

export function ProductScreen({ initialProductId = null }: Props) {
  const { snapshot, mutate } = useAppData()
  const { busy, error, run, clearError } = useWrite()
  const [openId, setOpenId] = useState<string | null>(initialProductId)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [kind, setKind] = useState<UnitKind>('weight')
  const headingRef = useRef<HTMLHeadingElement>(null)
  const newButtonRef = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)

  const open = openId === null ? undefined : snapshot.products.find((product) => product.id === openId)

  useEffect(() => {
    if (open) wasOpen.current = true
    else if (wasOpen.current) {
      wasOpen.current = false
      headingRef.current?.focus()
    }
  }, [open])

  if (open) return <ProductDetail product={open} onBack={() => setOpenId(null)} />

  const create = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    void run(async () => {
      const product = await mutate<Product>('POST', '/api/products', { name: trimmed, kind })
      setName('')
      setKind('weight')
      setCreating(false)
      setOpenId(product.id)
    })
  }

  const cancel = () => {
    clearError()
    setCreating(false)
    newButtonRef.current?.focus()
  }

  return (
    <section className="screen">
      <h1 ref={headingRef} tabIndex={-1}>
        Produtos
      </h1>

      {creating ? (
        <form className="form new-product" onSubmit={create}>
          <h2>Novo produto</h2>
          <div className="field">
            <label htmlFor="new-product-name">Nome do produto</label>
            <input
              id="new-product-name"
              value={name}
              maxLength={80}
              autoComplete="off"
              autoFocus
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <fieldset className="field choice-group">
            <legend>Tipo de unidade</legend>
            {KIND_OPTIONS.map((option) => (
              <label key={option.kind} className="choice">
                <input
                  type="radio"
                  name="new-product-kind"
                  checked={kind === option.kind}
                  onChange={() => setKind(option.kind)}
                />
                {option.label}
              </label>
            ))}
            <p className="muted hint">O tipo não pode ser mudado depois.</p>
          </fieldset>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="submit" className="button primary" disabled={busy || !name.trim()}>
              Criar produto
            </button>
            <button type="button" className="button" onClick={cancel}>
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          ref={newButtonRef}
          className="button primary new-product-button"
          onClick={() => {
            clearError()
            setCreating(true)
          }}
        >
          Novo produto
        </button>
      )}

      <ProductSearchList products={snapshot.products} onSelect={(product) => setOpenId(product.id)} />
    </section>
  )
}
