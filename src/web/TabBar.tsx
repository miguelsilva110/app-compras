import type { ReactNode } from 'react'

export type TabId = 'list' | 'compare' | 'products' | 'history' | 'settings'

const icon = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {children}
  </svg>
)

const TABS: { id: TabId; label: string; icon: ReactNode }[] = [
  {
    id: 'list',
    label: 'Lista',
    icon: icon(
      <>
        <path d="M9 6h11M9 12h11M9 18h11" />
        <path d="M4 6h.01M4 12h.01M4 18h.01" />
      </>,
    ),
  },
  {
    id: 'compare',
    label: 'Comparar',
    icon: icon(
      <>
        <path d="M12 4v16M5 20h14" />
        <path d="M5 7h14" />
        <path d="M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z" />
      </>,
    ),
  },
  {
    id: 'products',
    label: 'Produtos',
    icon: icon(
      <>
        <path d="M21 8l-9-5-9 5 9 5z" />
        <path d="M3 8v8l9 5 9-5V8M12 13v8" />
      </>,
    ),
  },
  {
    id: 'history',
    label: 'Histórico',
    icon: icon(
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>,
    ),
  },
  {
    id: 'settings',
    label: 'Definições',
    icon: icon(
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" />
      </>,
    ),
  },
]

type Props = { active: TabId; onSelect: (tab: TabId) => void }

export function TabBar({ active, onSelect }: Props) {
  return (
    <nav className="tabbar" aria-label="Navegação principal">
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          className="tab"
          aria-current={tab.id === active ? 'page' : undefined}
          onClick={() => onSelect(tab.id)}
        >
          {tab.icon}
          <span>{tab.label}</span>
        </button>
      ))}
    </nav>
  )
}
