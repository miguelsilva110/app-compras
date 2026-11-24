import { and, eq, ne } from 'drizzle-orm'
import { Hono } from 'hono'
import { categoryInput } from '../../shared/schemas'
import type { Category } from '../../shared/types'
import type { AppBindings } from '../auth'
import { categories } from '../db/schema'
import { fail, getDb, NOT_FOUND, OK, parseInput, readJson } from './http'
import type { Db } from './http'

// Provisório: a Tarefa 5 substitui isto por `normalizeName`.
const normalize = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

const categoryPatch = categoryInput
  .partial()
  .refine((p) => p.name !== undefined || p.emoji !== undefined, { message: 'Indique o que alterar.' })

async function assertNameFree(db: Db, groupId: string, name: string, exceptId?: string) {
  const rows = await db
    .select({ name: categories.name })
    .from(categories)
    .where(exceptId ? and(eq(categories.groupId, groupId), ne(categories.id, exceptId)) : eq(categories.groupId, groupId))
  const wanted = normalize(name)
  if (rows.some((row) => normalize(row.name) === wanted)) fail(409, 'Já existe uma categoria com esse nome.')
}

export async function assertCategoryInGroup(db: Db, groupId: string, categoryId: string) {
  const [row] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.groupId, groupId)))
    .limit(1)
  if (!row) fail(400, 'Categoria inválida.')
}

export function categoriesRoutes() {
  const routes = new Hono<AppBindings>()

  routes.post('/', async (c) => {
    const input = parseInput(categoryInput, await readJson(c))
    const db = getDb(c)
    const groupId = c.get('groupId')
    await assertNameFree(db, groupId, input.name)
    const category: Category = { id: crypto.randomUUID(), name: input.name, emoji: input.emoji ?? null }
    await db.insert(categories).values({ ...category, groupId })
    return c.json(category, 201)
  })

  routes.patch('/:id', async (c) => {
    const patch = parseInput(categoryPatch, await readJson(c))
    const db = getDb(c)
    const groupId = c.get('groupId')
    const id = c.req.param('id')
    const [current] = await db
      .select()
      .from(categories)
      .where(and(eq(categories.id, id), eq(categories.groupId, groupId)))
      .limit(1)
    if (!current) fail(NOT_FOUND.status, NOT_FOUND.message)
    if (patch.name !== undefined) await assertNameFree(db, groupId, patch.name, id)
    const [row] = await db
      .update(categories)
      .set({
        name: patch.name ?? current.name,
        emoji: patch.emoji === undefined ? current.emoji : patch.emoji,
      })
      .where(and(eq(categories.id, id), eq(categories.groupId, groupId)))
      .returning({ id: categories.id, name: categories.name, emoji: categories.emoji })
    if (!row) fail(NOT_FOUND.status, NOT_FOUND.message)
    return c.json(row satisfies Category)
  })

  routes.delete('/:id', async (c) => {
    const [row] = await getDb(c)
      .delete(categories)
      .where(and(eq(categories.id, c.req.param('id')), eq(categories.groupId, c.get('groupId'))))
      .returning({ id: categories.id })
    if (!row) fail(NOT_FOUND.status, NOT_FOUND.message)
    return c.json(OK)
  })

  return routes
}
