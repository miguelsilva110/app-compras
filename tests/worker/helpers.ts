import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import {
  aiSettings,
  categories,
  choices,
  groupMembers,
  groups,
  listItems,
  offers,
  products,
  sessions,
  stores,
  users,
} from '../../src/worker/db/schema'
import { createApp } from '../../src/worker/index'
import type { GoogleProfile } from '../../src/worker/auth'

export const USER_A: GoogleProfile = { email: 'ana@example.com', name: 'Ana', emailVerified: true }
export const USER_B: GoogleProfile = { email: 'maria@example.com', name: 'Maria', emailVerified: true }
// Fora de ALLOWED_EMAILS: só entra com convite.
export const USER_C: GoogleProfile = { email: 'convidado@example.com', name: 'Convidado', emailVerified: true }

export const db = drizzle(env.DB)

let currentProfile: GoogleProfile = USER_A

export const app = createApp({ exchangeGoogleCode: async () => currentProfile })

function cookiesFrom(res: Response): Record<string, string> {
  const jar: Record<string, string> = {}
  for (const line of res.headers.getSetCookie()) {
    const pair = line.split(';')[0] ?? ''
    const index = pair.indexOf('=')
    jar[pair.slice(0, index)] = pair.slice(index + 1)
  }
  return jar
}

const migrationFiles = import.meta.glob('../../migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>

const migrations = Object.keys(migrationFiles)
  .sort()
  .map((path) => ({ name: path.slice(path.lastIndexOf('/') + 1), sql: migrationFiles[path] as string }))

async function runMigrations(files: Array<{ sql: string }>) {
  const statements = files
    .flatMap((file) => file.sql.split('--> statement-breakpoint'))
    .map((s) => s.trim())
    .filter(Boolean)
  for (const statement of statements) {
    await env.DB.prepare(statement).run()
  }
}

export async function applyMigrations() {
  await runMigrations(migrations)
}

export async function applyMigrationsUpTo(name: string) {
  const last = migrations.findIndex((m) => m.name === name)
  if (last === -1) throw new Error(`Migração desconhecida: ${name}`)
  await runMigrations(migrations.slice(0, last + 1))
}

export async function applyMigrationFile(name: string) {
  const file = migrations.find((m) => m.name === name)
  if (!file) throw new Error(`Migração desconhecida: ${name}`)
  await runMigrations([file])
}

export async function resetDatabase() {
  await db.delete(aiSettings)
  await db.delete(listItems)
  await db.delete(choices)
  await db.delete(offers)
  await db.delete(products)
  await db.delete(categories)
  await db.delete(stores)
  await db.delete(sessions)
  await db.delete(groupMembers)
  await db.delete(groups)
  await db.delete(users)
}

export async function createSession(profile: GoogleProfile): Promise<string> {
  currentProfile = profile
  const start = await app.request('http://example.com/auth/google', undefined, env)
  const state = new URL(start.headers.get('location') ?? '').searchParams.get('state')
  const jar = cookiesFrom(start)
  const cookie = Object.entries(jar)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ')
  const res = await app.request(
    `http://example.com/auth/google/callback?code=abc&state=${state}`,
    { headers: { cookie } },
    env,
  )
  const session = cookiesFrom(res).session
  if (!session) throw new Error('Login de teste falhou')
  return session
}

export type Client = {
  get: (path: string) => Promise<Response>
  send: (method: string, path: string, body?: unknown) => Promise<Response>
  post: (path: string, body?: unknown) => Promise<Response>
  put: (path: string, body?: unknown) => Promise<Response>
  patch: (path: string, body?: unknown) => Promise<Response>
  del: (path: string) => Promise<Response>
}

export function clientFor(session: string): Client {
  const call = async (path: string, init: RequestInit = {}) =>
    await app.request(`http://example.com${path}`, { ...init, headers: { cookie: `session=${session}`, ...init.headers } }, env)
  const send = (method: string, path: string, body?: unknown) =>
    call(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  return {
    get: (path) => call(path),
    send,
    post: (path, body) => send('POST', path, body),
    put: (path, body) => send('PUT', path, body),
    patch: (path, body) => send('PATCH', path, body),
    del: (path) => call(path, { method: 'DELETE' }),
  }
}
