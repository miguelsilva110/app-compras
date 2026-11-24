import { useCallback, useEffect, useRef, useState } from 'react'
import type { Snapshot } from '../shared/types'
import { UnauthorizedError } from './api'
import { clearLocalSnapshot, loadLocalSnapshot, refreshSnapshotStatus } from './localStore'

export type Session =
  | { status: 'loading' }
  | { status: 'login' }
  | { status: 'unavailable'; message: string }
  | { status: 'ready'; snapshot: Snapshot; offline: boolean }

export type SessionControls = {
  session: Session
  reload: () => Promise<void>
  applySnapshot: (snapshot: Snapshot, options?: { online: boolean }) => void
  endSession: () => Promise<void>
}

export function useSession(): SessionControls {
  const [session, setSession] = useState<Session>({ status: 'loading' })
  const refreshing = useRef(false)
  const refreshQueued = useRef(false)
  const epoch = useRef(0)

  const endSession = useCallback(async () => {
    epoch.current += 1
    await clearLocalSnapshot()
    setSession({ status: 'login' })
  }, [])

  const refreshOnce = useCallback(async () => {
    const startedIn = epoch.current
    try {
      const { snapshot, offline } = await refreshSnapshotStatus()
      if (epoch.current !== startedIn) {
        await clearLocalSnapshot()
        return
      }
      setSession({ status: 'ready', snapshot, offline })
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        await endSession()
      } else if (epoch.current === startedIn) {
        const message = error instanceof Error ? error.message : 'Ocorreu um erro. Tente novamente.'
        setSession((current) => (current.status === 'ready' ? current : { status: 'unavailable', message }))
      }
    }
  }, [endSession])

  const reload = useCallback(async () => {
    if (refreshing.current) {
      refreshQueued.current = true
      return
    }
    refreshing.current = true
    const loopEpoch = epoch.current
    try {
      do {
        refreshQueued.current = false
        await refreshOnce()
      } while (refreshQueued.current && epoch.current === loopEpoch)
    } finally {
      refreshQueued.current = false
      refreshing.current = false
    }
  }, [refreshOnce])

  const applySnapshot = useCallback((snapshot: Snapshot, options?: { online: boolean }) => {
    setSession((current) =>
      current.status === 'ready' ? { ...current, snapshot, offline: options?.online ? false : current.offline } : current,
    )
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const local = await loadLocalSnapshot()
      if (cancelled) return
      if (local) setSession({ status: 'ready', snapshot: local, offline: false })
      await reload()
    })()
    return () => {
      cancelled = true
    }
  }, [reload])

  const isReady = session.status === 'ready'
  useEffect(() => {
    if (!isReady) return
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void reload()
    }
    window.addEventListener('focus', refreshWhenVisible)
    window.addEventListener('online', refreshWhenVisible)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    return () => {
      window.removeEventListener('focus', refreshWhenVisible)
      window.removeEventListener('online', refreshWhenVisible)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [isReady, reload])

  return { session, reload, applySnapshot, endSession }
}
