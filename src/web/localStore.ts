import { openDB } from 'idb'
import type { Snapshot } from '../shared/types'
import { OfflineError, api } from './api'

const STORE = 'snapshot'
const KEY = 'current'

type StoredSnapshot = { snapshot: Snapshot; savedAt: string }

const db = () =>
  openDB('app-compras', 1, {
    upgrade(database) {
      database.createObjectStore(STORE)
    },
  })

// A cópia guardada antes de uma atualização pode não ter os campos mais recentes.
export function normalizeSnapshot(raw: Partial<Snapshot>): Snapshot {
  return {
    stores: raw.stores ?? [],
    categories: raw.categories ?? [],
    products: (raw.products ?? []).map((p) => ({ ...p, categoryId: p.categoryId ?? null, emoji: p.emoji ?? null })),
    offers: (raw.offers ?? []).map((o) => ({ ...o, previousPriceCents: o.previousPriceCents ?? null, priceChangedAt: o.priceChangedAt ?? null })),
    choices: raw.choices ?? [],
    listItems: raw.listItems ?? [],
  }
}

export async function loadLocalSnapshot(): Promise<Snapshot | null> {
  const stored = (await (await db()).get(STORE, KEY)) as StoredSnapshot | undefined
  return stored ? normalizeSnapshot(stored.snapshot) : null
}

export async function saveLocalSnapshot(snapshot: Snapshot): Promise<void> {
  const stored: StoredSnapshot = { snapshot, savedAt: new Date().toISOString() }
  await (await db()).put(STORE, stored, KEY)
}

export async function clearLocalSnapshot(): Promise<void> {
  await (await db()).delete(STORE, KEY)
}

export async function refreshSnapshotStatus(): Promise<{ snapshot: Snapshot; offline: boolean }> {
  try {
    const snapshot = normalizeSnapshot(await api.get<Snapshot>('/api/snapshot'))
    await saveLocalSnapshot(snapshot)
    return { snapshot, offline: false }
  } catch (error) {
    if (error instanceof OfflineError) {
      const local = await loadLocalSnapshot()
      if (local) return { snapshot: local, offline: true }
    }
    throw error
  }
}

export async function refreshSnapshot(): Promise<Snapshot> {
  return (await refreshSnapshotStatus()).snapshot
}

export async function mutateWithStatus<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ result: T; refreshed: boolean }> {
  const result = await api.send<T>(method, path, body)
  let refreshed = false
  try {
    refreshed = !(await refreshSnapshotStatus()).offline
  } catch {
    // a gravação já foi feita; falhar aqui levaria a gravar duas vezes
  }
  return { result, refreshed }
}

export async function mutate<T>(method: string, path: string, body?: unknown): Promise<T> {
  return (await mutateWithStatus<T>(method, path, body)).result
}
