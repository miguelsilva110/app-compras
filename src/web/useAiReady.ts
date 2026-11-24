import { useEffect, useState } from 'react'
import { api } from './api'

type AiState = { available: boolean; hasKey: boolean }

export function useAiReady(): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let cancelled = false
    api
      .get<AiState>('/api/ai')
      .then((state) => {
        if (!cancelled) setReady(Boolean(state.available && state.hasKey))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])
  return ready
}
