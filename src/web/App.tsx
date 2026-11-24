import { useState } from 'react'
import { AppDataProvider } from './appData'
import { CompareScreen } from './screens/CompareScreen'
import { HistoryScreen } from './screens/HistoryScreen'
import { ListScreen } from './screens/ListScreen'
import { LoginScreen } from './screens/LoginScreen'
import { ProductScreen } from './screens/ProductScreen'
import { SettingsScreen } from './screens/SettingsScreen'
import { useSession } from './session'
import { TabBar, type TabId } from './TabBar'
import './styles.css'

export function App() {
  const { session, reload, applySnapshot, endSession } = useSession()
  const [tab, setTab] = useState<TabId>('list')
  const [openProductId, setOpenProductId] = useState<string | null>(null)

  const selectTab = (next: TabId) => {
    setOpenProductId(null)
    setTab(next)
  }
  const openProduct = (productId: string) => {
    setOpenProductId(productId)
    setTab('products')
  }

  if (session.status === 'loading') {
    return (
      <main className="centered" aria-busy="true">
        <p>A carregar…</p>
      </main>
    )
  }

  if (session.status === 'login') return <LoginScreen />

  if (session.status === 'unavailable') {
    return (
      <main className="centered">
        <h1>Sem ligação</h1>
        <p>{session.message} Verifique a ligação à internet e tente outra vez.</p>
        <button type="button" className="button primary" onClick={() => void reload()}>
          Tentar de novo
        </button>
      </main>
    )
  }

  return (
    <AppDataProvider
      snapshot={session.snapshot}
      reload={reload}
      onSnapshot={applySnapshot}
      onUnauthorized={endSession}
    >
      <div className="app">
        {session.offline && (
          <p className="banner" role="status">
            Sem ligação, a mostrar dados guardados
          </p>
        )}
        <div className="content">
          {tab === 'list' && <ListScreen onOpenProduct={openProduct} onSignedOut={endSession} />}
          {tab === 'compare' && <CompareScreen />}
          {tab === 'products' && <ProductScreen initialProductId={openProductId} />}
          {tab === 'history' && <HistoryScreen onSignedOut={endSession} stores={session.snapshot.stores} onChanged={() => void reload()} />}
          {tab === 'settings' && <SettingsScreen onSignedOut={endSession} />}
        </div>
        <TabBar active={tab} onSelect={selectTab} />
      </div>
    </AppDataProvider>
  )
}
