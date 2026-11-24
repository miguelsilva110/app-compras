import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Product, UnitKind } from '../../shared/types'
import { normalizeName } from '../../shared/names'
import { useAppData } from '../appData'
import { ProductDetail } from '../components/ProductDetail'
import { ProductFields } from '../components/ProductFields'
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
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [emoji, setEmoji] = useState<string | null>(null)
  const [filter, setFilter] = useState<string>('all')
  const headingRef = useRef<HTMLHeadingElement>(null)
  const newButtonRef = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)

  const visible = snapshot.products.filter((product) =>
    filter === 'all' ? true : filter === 'none' ? product.categoryId === null : product.categoryId === filter,
  )
  const duplicate = name.trim() ? snapshot.products.find((p) => normalizeName(p.name) === normalizeName(name)) : undefined
  const open = openId === null ? undefined : snapshot.products.find((product) => product.id === openId)

  useEffect(() => {
    if (open) wasOpen.current = true
    else if (wasOpen.current) {
      wasOpen.current = false
      headingRef.current?.focus()
    }
  }, [open])

  if (open) return <ProductDetail product={open} onBack={() => setOpenId(null)} onOpen={setOpenId} />

  const create = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    void run(async () => {
      const product = await mutate<Product>('POST', '/api/products', {
        name: trimmed,
        kind,
        ...(categoryId && { categoryId }),
        ...(emoji && { emoji }),
      })
      setName('')
      setKind('weight')
      setCategoryId(null)
      setEmoji(null)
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
          {duplicate && (
            <p className="notice" role="status">
              {`Já existe um produto chamado ${duplicate.name}. `}
              <button
                type="button"
                className="button"
                onClick={() => {
                  setCreating(false)
                  setOpenId(duplicate.id)
                }}
              >
                Abrir o produto existente
              </button>
            </p>
          )}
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
          <ProductFields idPrefix="new-product" name={name} categoryId={categoryId} emoji={emoji} onCategory={setCategoryId} onEmoji={setEmoji} />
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

      {snapshot.categories.length > 0 && (
        <div className="field">
          <label htmlFor="product-filter">Categoria</label>
          <select id="product-filter" value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="all">Todas</option>
            <option value="none">Sem categoria</option>
            {snapshot.categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <ProductSearchList products={visible} onSelect={(product) => setOpenId(product.id)} />
    </section>
  )
}
