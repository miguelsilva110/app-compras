import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Snapshot } from '../shared/types'
import { UnauthorizedError } from './api'
import { loadLocalSnapshot, mutate as storeMutate, mutateWithStatus } from './localStore'

export const CURRENT_STORE_KEY = 'app-compras.currentStoreId'

export type AppData = {
  snapshot: Snapshot
  currentStoreId: string | null
  setCurrentStoreId: (id: string | null) => void
  reload: () => Promise<void>
  mutate: typeof storeMutate
}

const AppDataContext = createContext<AppData | null>(null)

export function useAppData(): AppData {
  const value = useContext(AppDataContext)
  if (!value) throw new Error('useAppData tem de ser usado dentro de AppDataProvider')
  return value
}

function readStoredStoreId(): string | null {
  try {
    return localStorage.getItem(CURRENT_STORE_KEY)
  } catch {
    return null
  }
}

function writeStoredStoreId(id: string | null) {
  try {
    if (id === null) localStorage.removeItem(CURRENT_STORE_KEY)
    else localStorage.setItem(CURRENT_STORE_KEY, id)
  } catch {
    // armazenamento indisponível: a escolha vale só nesta sessão
  }
}

type Props = {
  snapshot: Snapshot
  reload: () => Promise<void>
  onSnapshot: (snapshot: Snapshot, options?: { online: boolean }) => void
  onUnauthorized: () => void
  children: ReactNode
}

export function AppDataProvider({ snapshot, reload, onSnapshot, onUnauthorized, children }: Props) {
  const [storedStoreId, setStoredStoreId] = useState<string | null>(readStoredStoreId)
  const storeExists = storedStoreId !== null && snapshot.stores.some((store) => store.id === storedStoreId)
  const currentStoreId = storeExists ? storedStoreId : null

  useEffect(() => {
    if (storedStoreId !== null && !storeExists) {
      writeStoredStoreId(null)
      setStoredStoreId(null)
    }
  }, [storedStoreId, storeExists])

  const setCurrentStoreId = useCallback((id: string | null) => {
    writeStoredStoreId(id)
    setStoredStoreId(id)
  }, [])

  const mutate = useCallback(
    async <T,>(method: string, path: string, body?: unknown): Promise<T> => {
      try {
        const { result, refreshed } = await mutateWithStatus<T>(method, path, body)
        const local = await loadLocalSnapshot()
        if (local) onSnapshot(local, { online: refreshed })
        if (!refreshed) void reload()
        return result
      } catch (error) {
        if (error instanceof UnauthorizedError) onUnauthorized()
        throw error
      }
    },
    [onSnapshot, onUnauthorized, reload],
  )

  const value = useMemo(
    () => ({ snapshot, currentStoreId, setCurrentStoreId, reload, mutate }),
    [snapshot, currentStoreId, setCurrentStoreId, reload, mutate],
  )

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>
}
