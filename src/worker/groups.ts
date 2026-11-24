import { eq } from 'drizzle-orm'
import { groupMembers, groups, users } from './db/schema'
import type { Db } from './routes/http'

export async function ensureGroup(db: Db, userId: string): Promise<{ groupId: string; created: boolean }> {
  const groupId = `g_${userId}`
  const [user] = await db.select({ name: users.name }).from(users).where(eq(users.id, userId))
  const now = new Date().toISOString()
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
  ])
  return { groupId, created: createdGroup.length > 0 }
}
