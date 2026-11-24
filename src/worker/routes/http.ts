import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import type { Context, MiddlewareHandler } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { ZodType } from 'zod'
import type { AppBindings } from '../auth'
import { listItems, offers, products, stores } from '../db/schema'

export type AppContext = Context<AppBindings>

export const getDb = (c: AppContext) => drizzle(c.env.DB)

export type Db = ReturnType<typeof getDb>

export function fail(status: 400 | 403 | 404 | 409 | 415, message: string): never {
  throw new HTTPException(status, { res: Response.json({ error: message }, { status }) })
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export const requireJsonBody: MiddlewareHandler<AppBindings> = async (c, next) => {
  if (MUTATING.has(c.req.method)) {
    const hasBody = c.req.method !== 'DELETE' || c.req.raw.body !== null
    const mime = (c.req.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase()
    if (hasBody && mime !== 'application/json') fail(415, 'O pedido tem de ser JSON (Content-Type: application/json).')
  }
  return next()
}

export async function readJson(c: AppContext): Promise<Record<string, unknown>> {
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    fail(400, 'JSON inválido.')
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) fail(400, 'O corpo do pedido tem de ser um objeto JSON.')
  return body as Record<string, unknown>
}

export function parseInput<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data, { error: () => 'Pedido inválido.' })
  if (!result.success) fail(400, result.error.issues[0]?.message ?? 'Pedido inválido.')
  return result.data
}

type OwnedTable = typeof stores | typeof products | typeof offers | typeof listItems

export async function findOwned<T extends OwnedTable>(
  db: Db,
  table: T,
  groupId: string,
  id: string,
): Promise<T['$inferSelect'] | undefined> {
  const [row] = await db
    .select()
    .from(table as OwnedTable)
    .where(and(eq(table.id, id), eq(table.groupId, groupId)))
    .limit(1)
  return row as T['$inferSelect'] | undefined
}

export async function requireOwned<T extends OwnedTable>(
  db: Db,
  table: T,
  groupId: string,
  id: string,
  onMissing: { status: 400 | 404; message: string },
): Promise<T['$inferSelect']> {
  const row = await findOwned(db, table, groupId, id)
  if (!row) fail(onMissing.status, onMissing.message)
  return row
}

export const OK = { ok: true } as const

export const NOT_FOUND = { status: 404, message: 'Não encontrado' } as const
