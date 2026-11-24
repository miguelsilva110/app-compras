import { and, eq, sql } from 'drizzle-orm'
import { categories, groupInvites, groupMembers, groups, users } from './db/schema'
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

export type Membership = { groupId: string; role: 'owner' | 'member' }

// Quem pertence a um grupo como convidado (member) vê esse grupo; senão vê o próprio.
export async function activeMembership(db: Db, userId: string): Promise<Membership | undefined> {
  const [row] = await db
    .select({ groupId: groupMembers.groupId, role: groupMembers.role })
    .from(groupMembers)
    .where(eq(groupMembers.userId, userId))
    .orderBy(sql`CASE WHEN ${groupMembers.role} = 'member' THEN 0 ELSE 1 END`, sql`${groupMembers.joinedAt} DESC`)
    .limit(1)
  return row
}

export async function isGuestMember(db: Db, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ groupId: groupMembers.groupId })
    .from(groupMembers)
    .where(and(eq(groupMembers.userId, userId), eq(groupMembers.role, 'member')))
    .limit(1)
  return Boolean(row)
}

export async function hasPendingInvite(db: Db, email: string): Promise<boolean> {
  const [row] = await db.select({ id: groupInvites.id }).from(groupInvites).where(eq(groupInvites.email, email.trim().toLowerCase())).limit(1)
  return Boolean(row)
}

export async function acceptInvites(db: Db, userId: string, email: string): Promise<void> {
  const invites = await db.select().from(groupInvites).where(eq(groupInvites.email, email.trim().toLowerCase()))
  if (invites.length === 0) return
  const now = new Date().toISOString()
  const [first, ...rest] = invites.flatMap((invite) => [
    db.insert(groupMembers).values({ groupId: invite.groupId, userId, role: 'member', joinedAt: now }).onConflictDoNothing(),
    db.delete(groupInvites).where(eq(groupInvites.id, invite.id)),
  ])
  await db.batch([first!, ...rest])
}
