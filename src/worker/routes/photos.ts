import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppBindings } from '../auth'
import { productPhotos, products } from '../db/schema'
import { fail, getDb, NOT_FOUND, OK, parseInput, readJson, requireOwned } from './http'

const MAX_PHOTO_CHARS = 150_000

const photoInput = z.object({
  mime: z.enum(['image/jpeg', 'image/webp'], { error: 'Formato de imagem não suportado.' }),
  data: z
    .string({ error: 'Imagem em falta.' })
    .min(1, 'Imagem em falta.')
    .max(MAX_PHOTO_CHARS, 'Imagem demasiado grande.')
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Imagem inválida.')
    .refine((v) => v.length % 4 === 0, 'Imagem inválida.'),
})

export function photosRoutes() {
  const routes = new Hono<AppBindings>()

  routes.put('/:id/photo', async (c) => {
    const input = parseInput(photoInput, await readJson(c))
    const db = getDb(c)
    const groupId = c.get('groupId')
    const product = await requireOwned(db, products, groupId, c.req.param('id'), NOT_FOUND)
    const updatedAt = new Date().toISOString()
    await db
      .insert(productPhotos)
      .values({ productId: product.id, groupId, mime: input.mime, data: input.data, updatedAt })
      .onConflictDoUpdate({ target: productPhotos.productId, set: { mime: input.mime, data: input.data, updatedAt } })
    return c.json({ ...OK, photoVersion: updatedAt })
  })

  routes.get('/:id/photo', async (c) => {
    const [row] = await getDb(c)
      .select()
      .from(productPhotos)
      .where(and(eq(productPhotos.productId, c.req.param('id')), eq(productPhotos.groupId, c.get('groupId'))))
      .limit(1)
    if (!row) fail(NOT_FOUND.status, NOT_FOUND.message)
    const binary = atob(row.data)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return c.body(bytes, 200, { 'Content-Type': row.mime, 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' })
  })

  routes.delete('/:id/photo', async (c) => {
    const [row] = await getDb(c)
      .delete(productPhotos)
      .where(and(eq(productPhotos.productId, c.req.param('id')), eq(productPhotos.groupId, c.get('groupId'))))
      .returning({ id: productPhotos.productId })
    if (!row) fail(NOT_FOUND.status, NOT_FOUND.message)
    return c.json(OK)
  })

  return routes
}
