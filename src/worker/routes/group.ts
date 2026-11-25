import { and, count, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppBindings } from '../auth'
import { groupInvites, groupMembers, groups, sessions, users } from '../db/schema'
import { isEmailAllowed } from '../auth'
import { acceptInvite, isGuestMember } from '../groups'
import { fail, getDb, NOT_FOUND, OK, parseInput, readJson } from './http'

const MAX_PENDING_INVITES = 10

const inviteInput = z.object({
  email: z
    .string({ error: 'Indique o email.' })
    .trim()
    .toLowerCase()
    .max(254, 'Email demasiado longo.')
    .email('Email inválido.'),
})

const renameInput = z.object({
  name: z.string({ error: 'Indique o nome.' }).trim().min(1, 'Indique o nome.').max(60, 'Nome demasiado longo.'),
})

export function groupRoutes() {
  const routes = new Hono<AppBindings>()

  const requireOwner = (role: string) => {
    if (role !== 'owner') fail(403, 'Só o dono do grupo pode fazer isto.')
  }

  routes.get('/', async (c) => {
    const db = getDb(c)
    const groupId = c.get('groupId')
    const [group] = await db.select({ id: groups.id, name: groups.name }).from(groups).where(eq(groups.id, groupId))
    const members = await db
      .select({ userId: users.id, name: users.name, email: users.email, role: groupMembers.role })
      .from(groupMembers)
      .innerJoin(users, eq(users.id, groupMembers.userId))
      .where(eq(groupMembers.groupId, groupId))
      .orderBy(groupMembers.joinedAt)
    const invites = await db
      .select({ id: groupInvites.id, email: groupInvites.email, createdAt: groupInvites.createdAt })
      .from(groupInvites)
      .where(eq(groupInvites.groupId, groupId))
      .orderBy(groupInvites.createdAt)
    const received = await db
      .select({ id: groupInvites.id, groupName: groups.name, ownerName: users.name, createdAt: groupInvites.createdAt })
      .from(groupInvites)
      .innerJoin(groups, eq(groups.id, groupInvites.groupId))
      .innerJoin(users, eq(users.id, groupInvites.invitedBy))
      .where(eq(groupInvites.email, c.get('user').email))
    return c.json({ group, role: c.get('groupRole'), me: c.get('user').id, members, invites, received })
  })

  routes.patch('/', async (c) => {
    requireOwner(c.get('groupRole'))
    const { name } = parseInput(renameInput, await readJson(c))
    await getDb(c).update(groups).set({ name }).where(eq(groups.id, c.get('groupId')))
    return c.json({ id: c.get('groupId'), name })
  })

  routes.post('/invites', async (c) => {
    requireOwner(c.get('groupRole'))
    const { email } = parseInput(inviteInput, await readJson(c))
    const db = getDb(c)
    const groupId = c.get('groupId')

    const [member] = await db
      .select({ userId: users.id })
      .from(groupMembers)
      .innerJoin(users, eq(users.id, groupMembers.userId))
      .where(and(eq(groupMembers.groupId, groupId), eq(users.email, email)))
    if (member) fail(409, 'Esta pessoa já está no grupo.')
    const [dup] = await db.select({ id: groupInvites.id }).from(groupInvites).where(and(eq(groupInvites.groupId, groupId), eq(groupInvites.email, email)))
    if (dup) fail(409, 'Esta pessoa já tem um convite pendente.')
    const [pending] = await db.select({ n: count() }).from(groupInvites).where(eq(groupInvites.groupId, groupId))
    if ((pending?.n ?? 0) >= MAX_PENDING_INVITES) fail(400, `No máximo ${MAX_PENDING_INVITES} convites pendentes.`)

    const invite = { id: crypto.randomUUID(), groupId, email, invitedBy: c.get('user').id, createdAt: new Date().toISOString() }
    await db.insert(groupInvites).values(invite)
    return c.json({ id: invite.id, email, createdAt: invite.createdAt }, 201)
  })

  routes.post('/invitations/:id/accept', async (c) => {
    const user = c.get('user')
    const ok = await acceptInvite(getDb(c), user.id, user.email, c.req.param('id'))
    if (!ok) fail(NOT_FOUND.status, NOT_FOUND.message)
    return c.json(OK)
  })

  routes.delete('/invitations/:id', async (c) => {
    const [row] = await getDb(c)
      .delete(groupInvites)
      .where(and(eq(groupInvites.id, c.req.param('id')), eq(groupInvites.email, c.get('user').email)))
      .returning({ id: groupInvites.id })
    if (!row) fail(NOT_FOUND.status, NOT_FOUND.message)
    return c.json(OK)
  })

  routes.delete('/invites/:id', async (c) => {
    requireOwner(c.get('groupRole'))
    const [row] = await getDb(c)
      .delete(groupInvites)
      .where(and(eq(groupInvites.id, c.req.param('id')), eq(groupInvites.groupId, c.get('groupId'))))
      .returning({ id: groupInvites.id })
    if (!row) fail(NOT_FOUND.status, NOT_FOUND.message)
    return c.json(OK)
  })

  routes.delete('/members/:userId', async (c) => {
    requireOwner(c.get('groupRole'))
    const db = getDb(c)
    const userId = c.req.param('userId')
    if (userId === c.get('user').id) fail(400, 'O dono não pode ser removido.')
    const [row] = await db
      .delete(groupMembers)
      .where(and(eq(groupMembers.groupId, c.get('groupId')), eq(groupMembers.userId, userId), eq(groupMembers.role, 'member')))
      .returning({ userId: groupMembers.userId })
    if (!row) fail(NOT_FOUND.status, NOT_FOUND.message)
    const [target] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId))
    const keepsAccess = (target ? isEmailAllowed(c.env.ALLOWED_EMAILS, target.email) : false) || (await isGuestMember(db, userId))
    if (!keepsAccess) await db.delete(sessions).where(eq(sessions.userId, userId))
    return c.json(OK)
  })

  routes.post('/leave', async (c) => {
    if (c.get('groupRole') === 'owner') fail(400, 'O dono não pode sair do grupo.')
    const db = getDb(c)
    const user = c.get('user')
    await db.delete(groupMembers).where(and(eq(groupMembers.groupId, c.get('groupId')), eq(groupMembers.userId, user.id)))
    // Sem acesso próprio (fora de ALLOWED_EMAILS), a sessão termina.
    const keepsAccess = isEmailAllowed(c.env.ALLOWED_EMAILS, user.email) || (await isGuestMember(db, user.id))
    if (!keepsAccess) await db.delete(sessions).where(eq(sessions.userId, user.id))
    return c.json({ ...OK, keepsAccess })
  })

  return routes
}
