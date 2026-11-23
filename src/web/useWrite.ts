import { useState } from 'react'
import { UnauthorizedError } from './api'
import { errorMessage } from './format'

export function useWrite() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(action: () => Promise<void>): Promise<boolean> {
    setBusy(true)
    setError(null)
    try {
      await action()
      return true
    } catch (e) {
      if (!(e instanceof UnauthorizedError)) setError(errorMessage(e))
      return false
    } finally {
      setBusy(false)
    }
  }

  return { busy, error, run, clearError: () => setError(null) }
}
