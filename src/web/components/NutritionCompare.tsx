import type { Offer } from '../../shared/types'
import { NUTRITION_ROWS, formatNumber } from '../format'

type Props = { offers: Offer[]; storeName: (id: string) => string }

export function NutritionCompare({ offers, storeName }: Props) {
  const rows = NUTRITION_ROWS.filter(({ key }) => offers.some((offer) => offer.nutrition?.[key] !== undefined))
  if (rows.length === 0) return <p className="empty">Nenhuma oferta tem nutrição registada</p>

  return (
    <div className="nutrition-compare" role="region" aria-label="Comparação de nutrição" tabIndex={0}>
      <p className="muted hint">Valores por 100 g/ml</p>
      <table>
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">Nutriente</span>
            </th>
            {offers.map((offer) => (
              <th scope="col" key={offer.id}>
                <span>{storeName(offer.storeId)}</span>
                <span className="muted">{offer.brand}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, label, unit }) => (
            <tr key={key}>
              <th scope="row">{`${label} (${unit})`}</th>
              {offers.map((offer) => {
                const value = offer.nutrition?.[key]
                return (
                  <td key={offer.id} className="num">
                    {value === undefined ? '–' : formatNumber(value)}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
