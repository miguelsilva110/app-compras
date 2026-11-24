import { useState } from 'react'
import type { Product } from '../../shared/types'
import { useAppData } from '../appData'
import { errorMessage } from '../format'
import { THUMBNAIL_SIDE, photoToBase64 } from '../photo'
import { photoUrl } from './ProductIcon'

export function PhotoField({ product }: { product: Product }) {
  const { mutate } = useAppData()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const url = photoUrl(product)

  const choose = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      const photo = await photoToBase64(file, THUMBNAIL_SIDE)
      await mutate('PUT', `/api/products/${product.id}/photo`, photo)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await mutate('DELETE', `/api/products/${product.id}/photo`)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="field photo-field">
      <span className="field-label">Foto</span>
      {url && <img className="product-photo large" src={url} alt={`Foto de ${product.name}`} />}
      <div className="actions">
        <label className="button photo-button" htmlFor={`photo-${product.id}`} aria-disabled={busy}>
          {busy ? 'A guardar…' : url ? 'Trocar foto' : 'Tirar ou escolher foto'}
        </label>
        <input
          id={`photo-${product.id}`}
          className="visually-hidden"
          type="file"
          accept="image/*"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            void choose(file)
          }}
        />
        {url && (
          <button type="button" className="button" disabled={busy} onClick={() => void remove()}>
            Remover foto
          </button>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
