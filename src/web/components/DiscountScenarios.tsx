import type { Scenario } from '../../shared/discount'
import { formatEuro } from '../../shared/units'

export function DiscountScenarios({ scenarios }: { scenarios: Scenario[] }) {
  if (scenarios.length === 0) return null
  return (
    <section className="discount-scenarios" aria-label="Comparar com desconto da loja">
      <h2>Compensa fazer tudo numa loja?</h2>
      {scenarios.map((s) => {
        const worth = s.savingCents > 0
        return (
          <div key={s.store.id} className="scenario">
            <p>
              <strong>{`Tudo no ${s.store.name} (−${s.percent}%)`}</strong>
              <span className="num"> {formatEuro(s.allInStoreCents)}</span>
            </p>
            <p className="muted">
              {`Repartido pelas lojas: ${formatEuro(s.splitCents)}. `}
              {worth ? `Compensa: poupas ${formatEuro(s.savingCents)}.` : s.savingCents === 0 ? 'Fica igual.' : `Não compensa: custa mais ${formatEuro(-s.savingCents)}.`}
            </p>
            {s.missing > 0 && <p className="muted">{`${s.missing} sem oferta nesta loja, fora das contas.`}</p>}
            {(s.until || s.note) && <p className="muted">{[s.until && `Até ${s.until.split('-').reverse().join('/')}`, s.note].filter(Boolean).join(' · ')}</p>}
          </div>
        )
      })}
    </section>
  )
}
