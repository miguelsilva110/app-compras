import { env } from 'cloudflare:workers'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Product, Snapshot } from '../../src/shared/types'
import { applyMigrations, clientFor, createSession, resetDatabase, USER_A, USER_B, USER_C } from './helpers'

type Client = ReturnType<typeof clientFor>
type GroupInfo = {
  role: 'owner' | 'member'
  me: string
  members: { userId: string; email: string; role: string }[]
  invites: { id: string; email: string }[]
  received: { id: string; ownerName: string }[]
}

const json = async <T>(res: Response) => (await res.json()) as T
const group = async (c: Client) => json<GroupInfo>(await c.get('/api/group'))
const snapshot = async (c: Client) => json<Snapshot>(await c.get('/api/snapshot'))
const product = async (c: Client, name: string) => json<Product>(await c.post('/api/products', { name, kind: 'weight' }))
const invite = (c: Client, email: string) => c.post('/api/group/invites', { email })
const accept = async (c: Client) => {
  const [first] = (await group(c)).received
  return c.post(`/api/group/invitations/${first!.id}/accept`, {})
}
const count = async (sql: string) => (await env.DB.prepare(sql).first<{ n: number }>())?.n

beforeAll(applyMigrations)
beforeEach(resetDatabase)

describe('grupo: convites', () => {
  it('o dono vê o grupo, o papel e a si próprio como membro', async () => {
    const a = clientFor(await createSession(USER_A))
    const info = await group(a)
    expect(info.role).toBe('owner')
    expect(info.members).toEqual([expect.objectContaining({ email: 'ana@example.com', role: 'owner' })])
    expect(info.invites).toEqual([])
  })

  it('sem convite quem não está em ALLOWED_EMAILS não entra; com convite entra e vê o grupo', async () => {
    const a = clientFor(await createSession(USER_A))
    await expect(createSession(USER_C)).rejects.toThrow()

    await product(a, 'Arroz')
    expect((await invite(a, 'Convidado@Example.com')).status).toBe(201)
    const c = clientFor(await createSession(USER_C))

    expect((await group(c)).role).toBe('owner')
    expect((await snapshot(c)).products).toEqual([])
    expect((await group(c)).received).toHaveLength(1)
    expect((await accept(c)).status).toBe(200)

    expect((await snapshot(c)).products.map((p) => p.name)).toEqual(['Arroz'])
    expect((await group(c)).role).toBe('member')
    const info = await group(a)
    expect(info.invites).toEqual([])
    expect(info.members.map((m) => m.email).sort()).toEqual(['ana@example.com', 'convidado@example.com'])
    expect(await count("SELECT COUNT(*) AS n FROM group_members WHERE role = 'member' AND user_id = (SELECT id FROM users WHERE email = 'convidado@example.com')")).toBe(1)
  })

  it('os membros editam os mesmos dados e a escolha é uma só', async () => {
    const a = clientFor(await createSession(USER_A))
    await invite(a, USER_C.email)
    const c = clientFor(await createSession(USER_C))
    await accept(c)

    const rice = await product(c, 'Arroz')
    expect((await snapshot(a)).products.map((p) => p.id)).toEqual([rice.id])

    await a.put(`/api/choices/${rice.id}`, { kind: 'cheapest' })
    await c.put(`/api/choices/${rice.id}`, { kind: 'cheapest' })
    expect((await snapshot(a)).choices).toHaveLength(1)
  })

  it('só o dono convida, cancela e remove', async () => {
    const a = clientFor(await createSession(USER_A))
    await invite(a, USER_C.email)
    const c = clientFor(await createSession(USER_C))
    await accept(c)
    const ownerId = (await group(a)).me

    expect((await invite(c, 'x@example.com')).status).toBe(403)
    expect((await c.del(`/api/group/members/${ownerId}`)).status).toBe(403)
    expect((await c.del('/api/group/invites/qualquer')).status).toBe(403)
  })

  it('validações: email inválido, duplicado, já membro e limite de 10', async () => {
    const a = clientFor(await createSession(USER_A))
    expect((await invite(a, 'não é email')).status).toBe(400)
    expect((await invite(a, 'ana@example.com')).status).toBe(409)
    expect((await invite(a, 'x@example.com')).status).toBe(201)
    expect((await invite(a, 'X@example.com')).status).toBe(409)
    for (let i = 0; i < 9; i++) expect((await invite(a, `p${i}@example.com`)).status).toBe(201)
    expect((await invite(a, 'extra@example.com')).status).toBe(400)
  })

  it('cancelar um convite impede a entrada; convite de outro grupo dá 404', async () => {
    const a = clientFor(await createSession(USER_A))
    const b = clientFor(await createSession(USER_B))
    const { id } = await json<{ id: string }>(await invite(a, USER_C.email))

    expect((await b.del(`/api/group/invites/${id}`)).status).toBe(404)
    expect((await a.del(`/api/group/invites/${id}`)).status).toBe(200)
    await expect(createSession(USER_C)).rejects.toThrow()
  })
})

describe('grupo: aceitar e recusar', () => {
  it('só o convidado aceita ou recusa o seu convite; recusar mantém o acesso próprio', async () => {
    const a = clientFor(await createSession(USER_A))
    const b = clientFor(await createSession(USER_B))
    await invite(a, USER_B.email)
    const [received] = (await group(b)).received
    expect((await a.post(`/api/group/invitations/${received!.id}/accept`, {})).status).toBe(404)
    expect((await a.del(`/api/group/invitations/${received!.id}`)).status).toBe(404)
    expect((await b.del(`/api/group/invitations/${received!.id}`)).status).toBe(200)
    expect((await group(b)).received).toEqual([])
    expect((await group(a)).invites).toEqual([])
    expect((await group(b)).role).toBe('owner')
  })
})

describe('grupo: remover e sair', () => {
  it('remover um convidado termina a sessão e impede novo login', async () => {
    const a = clientFor(await createSession(USER_A))
    await invite(a, USER_C.email)
    const c = clientFor(await createSession(USER_C))
    await accept(c)
    const guest = (await group(a)).members.find((m) => m.email === USER_C.email)!

    expect((await a.del(`/api/group/members/${guest.userId}`)).status).toBe(200)
    expect((await c.get('/api/snapshot')).status).toBe(401)
    await expect(createSession(USER_C)).rejects.toThrow()
    expect((await group(a)).members).toHaveLength(1)
  })

  it('o dono não se pode remover nem sair, e remover um não-membro dá 404', async () => {
    const a = clientFor(await createSession(USER_A))
    const ownerId = (await group(a)).me
    expect((await a.del(`/api/group/members/${ownerId}`)).status).toBe(400)
    expect((await a.post('/api/group/leave', {})).status).toBe(400)
    expect((await a.del('/api/group/members/desconhecido')).status).toBe(404)
  })

  it('um convidado sem acesso próprio que sai perde o acesso', async () => {
    const a = clientFor(await createSession(USER_A))
    await invite(a, USER_C.email)
    const c = clientFor(await createSession(USER_C))
    await accept(c)

    const res = await c.post('/api/group/leave', {})
    expect(await res.json()).toMatchObject({ ok: true, keepsAccess: false })
    expect((await c.get('/api/snapshot')).status).toBe(401)
  })

  it('quem tem acesso próprio vê o grupo do dono depois de entrar de novo, e volta ao seu ao sair', async () => {
    const a = clientFor(await createSession(USER_A))
    const b = clientFor(await createSession(USER_B))
    await product(b, 'Do Maria')
    await product(a, 'Da Ana')

    await invite(a, USER_B.email)
    expect((await snapshot(b)).products.map((p) => p.name)).toEqual(['Do Maria'])
    expect((await group(b)).received).toHaveLength(1)
    await accept(b)
    const b2 = clientFor(await createSession(USER_B))
    expect((await snapshot(b2)).products.map((p) => p.name)).toEqual(['Da Ana'])

    const left = await b2.post('/api/group/leave', {})
    expect(await left.json()).toMatchObject({ keepsAccess: true })
    expect((await snapshot(b2)).products.map((p) => p.name)).toEqual(['Do Maria'])
  })

  it('os dados criados por um membro ficam no grupo quando ele sai', async () => {
    const a = clientFor(await createSession(USER_A))
    await invite(a, USER_C.email)
    const c = clientFor(await createSession(USER_C))
    await accept(c)
    await product(c, 'Feijão')
    await c.post('/api/group/leave', {})
    expect((await snapshot(a)).products.map((p) => p.name)).toEqual(['Feijão'])
  })
})

describe('grupo: nome', () => {
  it('o dono muda o nome, um membro não, e o nome é validado', async () => {
    const a = clientFor(await createSession(USER_A))
    await invite(a, 'convidado@example.com')
    const c = clientFor(await createSession(USER_C))
    await accept(c)

    const res = await a.patch('/api/group', { name: '  Casa  ' })
    expect(res.status).toBe(200)
    expect(((await json<{ group: { name: string } }>(await a.get('/api/group'))).group.name)).toBe('Casa')
    expect((await a.patch('/api/group', { name: '   ' })).status).toBe(400)
    expect((await c.patch('/api/group', { name: 'Outro' })).status).toBe(403)
  })
})
