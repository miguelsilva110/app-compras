import type { PricePoint } from '../../shared/types'
import { formatEuro } from '../../shared/units'

const W = 300
const H = 110
const PAD = 14

export function PriceChart({ points, unitLabel = '' }: { points: PricePoint[]; unitLabel?: string }) {
  if (points.length < 2) return <p className="muted">Ainda sem alterações de preço</p>

  const values = points.map((p) => p.pricePerBaseCents)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const x = (i: number) => PAD + (i * (W - 2 * PAD)) / (points.length - 1)
  const y = (v: number) => (max === min ? H / 2 : H - PAD - ((v - min) * (H - 2 * PAD)) / (max - min))
  const path = points.map((p, i) => `${x(i)},${y(p.pricePerBaseCents)}`).join(' ')
  const suffix = unitLabel ? `/${unitLabel}` : ''

  return (
    <figure className="price-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Preço por unidade, de ${formatEuro(min)} a ${formatEuro(max)}${suffix}`}>
        <polyline points={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        {points.map((p, i) => (
          <circle key={`${p.recordedAt}-${i}`} cx={x(i)} cy={y(p.pricePerBaseCents)} r="4" fill="currentColor" />
        ))}
      </svg>
      <figcaption className="muted">
        <span className="num">{`Mínimo ${formatEuro(min)}${suffix}`}</span> · <span className="num">{`Máximo ${formatEuro(max)}${suffix}`}</span>
      </figcaption>
    </figure>
  )
}
