import { and, eq, sql } from 'drizzle-orm'
import { categories, groupMembers, groups, users } from './db/schema'
import type { Db } from './routes/http'

export const DEFAULT_CATEGORIES = [
  { name: 'Laticínios', emoji: '🥛' },
  { name: 'Proteínas', emoji: '🥩' },
  { name: 'Fruta e legumes', emoji: '🥦' },
  { name: 'Cereais e massas', emoji: '🍝' },
  { name: 'Bebidas', emoji: '🥤' },
  { name: 'Casa e higiene', emoji: '🧴' },
] as const

export async function ensureGroup(db: Db, userId: string): Promise<{ groupId: string; created: boolean }> {
  const groupId = `g_${userId}`
  const [user] = await db.select({ name: users.name }).from(users).where(eq(users.id, userId))
  const now = new Date().toISOString()
  // Só o pedido que criou o grupo (created_at igual a `now`) semeia as categorias iniciais.
  const seedCategories = DEFAULT_CATEGORIES.map(({ name, emoji }, index) =>
    db
      .insert(categories)
      .select(
        db
          .select({
            id: sql<string>`${`c_${groupId}_${index + 1}`}`.as('id'),
            groupId: groups.id,
            name: sql<string>`${name}`.as('name'),
            emoji: sql<string>`${emoji}`.as('emoji'),
          })
          .from(groups)
          .where(and(eq(groups.id, groupId), eq(groups.createdAt, now))),
      )
      .onConflictDoNothing(),
  )
  const [createdGroup] = await db.batch([
    db
      .insert(groups)
      .values({ id: groupId, name: user?.name ?? 'Grupo', createdAt: now })
      .onConflictDoNothing()
      .returning({ id: groups.id }),
    db
      .insert(groupMembers)
      .values({ groupId, userId, role: 'owner', joinedAt: now })
      .onConflictDoNothing()
      .returning({ groupId: groupMembers.groupId }),
    ...seedCategories,
  ])
  return { groupId, created: createdGroup.length > 0 }
}
