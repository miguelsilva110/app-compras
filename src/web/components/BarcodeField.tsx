import { useEffect, useRef, useState } from 'react'
import type { Nutrition, Unit } from '../../shared/types'
import { UnauthorizedError, api } from '../api'
import { errorMessage } from '../format'

export type BarcodeProduct = {
  found: true
  name: string
  brand: string
  packQty: number | null
  packUnit: Unit | null
  nutrition: Nutrition | null
}

type Props = { onFound: (product: BarcodeProduct) => void }

const SCAN_INTERVAL_MS = 300

function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const codeRef = useRef(onCode)
  codeRef.current = onCode

  useEffect(() => {
    let stopped = false
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setInterval> | undefined

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        if (stopped || !video.current) return
        video.current.srcObject = stream
        await video.current.play()
        const { createDetector } = await import('../barcode')
        const detector = await createDetector()
        timer = setInterval(() => {
          if (!video.current) return
          detector
            .detect(video.current)
            .then((codes) => {
              const code = codes[0]?.rawValue
              if (code && !stopped) codeRef.current(code)
            })
            .catch(() => {})
        }, SCAN_INTERVAL_MS)
      } catch {
        if (!stopped) setProblem('Não foi possível usar a câmara. Escreva o código.')
      }
    }
    void start()
    return () => {
      stopped = true
      if (timer) clearInterval(timer)
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  return (
    <div className="scanner">
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : (
        <video ref={video} className="scanner-video" playsInline muted aria-label="Câmara a ler o código de barras" />
      )}
      <button type="button" className="button" onClick={onClose}>
        Fechar câmara
      </button>
    </div>
  )
}

export function BarcodeField({ onFound }: Props) {
  const [code, setCode] = useState('')
  const [scanning, setScanning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const lookingUp = useRef(false)

  async function lookup(value: string) {
    const ean = value.trim()
    if (lookingUp.current || !ean) return
    lookingUp.current = true
    setBusy(true)
    setNote(null)
    setFailure(null)
    try {
      const result = await api.get<{ found: false } | BarcodeProduct>(`/api/barcode/${encodeURIComponent(ean)}`)
      if (result.found) {
        onFound(result)
        setNote('Campos preenchidos pelo Open Food Facts. Confirme os valores antes de guardar.')
      } else {
        setNote('Código não encontrado no Open Food Facts. Preencha à mão ou com foto.')
      }
    } catch (error) {
      if (!(error instanceof UnauthorizedError)) setFailure(errorMessage(error))
    } finally {
      lookingUp.current = false
      setBusy(false)
    }
  }

  const onCode = (scanned: string) => {
    setScanning(false)
    setCode(scanned)
    void lookup(scanned)
  }

  return (
    <details className="details barcode-field">
      <summary>Código de barras (opcional)</summary>
      <div className="field">
        <label htmlFor="barcode-input">Código</label>
        <input id="barcode-input" inputMode="numeric" autoComplete="off" value={code} placeholder="Por exemplo 5601234567890" onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void lookup(code)
            }
          }}
        />
      </div>
      <div className="actions">
        <button type="button" className="button" disabled={busy || !code.trim()} onClick={() => void lookup(code)}>
          {busy ? 'A procurar…' : 'Procurar'}
        </button>
        <button type="button" className="button" disabled={busy} onClick={() => setScanning((v) => !v)}>
          {scanning ? 'Fechar câmara' : 'Ler com a câmara'}
        </button>
      </div>
      {scanning && <Scanner onCode={onCode} onClose={() => setScanning(false)} />}
      {note && (
        <p className="notice" role="status">
          {note}
        </p>
      )}
      {failure && (
        <p className="error" role="alert">
          {failure}
        </p>
      )}
    </details>
  )
}
