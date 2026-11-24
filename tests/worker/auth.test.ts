import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import migrationSql from '../../migrations/0000_init.sql?raw'
import { sessions, users } from '../../src/worker/db/schema'
import { createApp } from '../../src/worker/index'
import type { GoogleProfile } from '../../src/worker/auth'

const db = drizzle(env.DB)

let profile: GoogleProfile
let exchangeCalls: Array<{ code: string; codeVerifier: string }>

const app = createApp({
  exchangeGoogleCode: async (_env, code, codeVerifier) => {
    exchangeCalls.push({ code, codeVerifier })
    return profile
  },
})

const request = (path: string, init?: RequestInit) => app.request(`http://example.com${path}`, init, env)

function cookiesFrom(res: Response): Record<string, string> {
  const jar: Record<string, string> = {}
  for (const line of res.headers.getSetCookie()) {
    const pair = line.split(';')[0] ?? ''
    const index = pair.indexOf('=')
    jar[pair.slice(0, index)] = pair.slice(index + 1)
  }
  return jar
}

const cookieHeader = (jar: Record<string, string>) =>
  Object.entries(jar)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ')

async function startLogin() {
  const res = await request('/auth/google')
  const location = new URL(res.headers.get('location') ?? '')
  return { res, location, jar: cookiesFrom(res) }
}

async function login(p: GoogleProfile) {
  profile = p
  const { location, jar } = await startLogin()
  const res = await request(`/auth/google/callback?code=abc&state=${location.searchParams.get('state')}`, {
    headers: { cookie: cookieHeader(jar) },
  })
  return { res, session: cookiesFrom(res).session }
}

function only<T>(rows: T[]): T {
  expect(rows).toHaveLength(1)
  return rows[0] as T
}

async function loginOk(p: GoogleProfile) {
  const result = await login(p)
  expect(result.session).toBeTruthy()
  return { res: result.res, session: result.session as string }
}

const withSession = (session: string) => ({ headers: { cookie: `session=${session}` } })

beforeAll(async () => {
  const statements = migrationSql
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
    .filter(Boolean)
  for (const statement of statements) {
    await env.DB.prepare(statement).run()
  }
})

beforeEach(async () => {
  exchangeCalls = []
  await db.delete(sessions)
  await db.delete(users)
})

describe('GET /auth/google', () => {
  it('redireciona para a Google com PKCE e guarda state e code_verifier em cookies HttpOnly', async () => {
    const { res, location } = await startLogin()
    expect(res.status).toBe(302)
    expect(location.origin + location.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(location.searchParams.get('client_id')).toBe(env.GOOGLE_CLIENT_ID)
    expect(location.searchParams.get('redirect_uri')).toBe(`${env.APP_URL}/auth/google/callback`)
    expect(location.searchParams.get('code_challenge_method')).toBe('S256')
    expect(location.searchParams.get('code_challenge')).toBeTruthy()
    expect(location.searchParams.get('state')).toBeTruthy()

    const cookies = res.headers.getSetCookie()
    for (const name of ['oauth_state', 'oauth_verifier']) {
      const cookie = cookies.find((c) => c.startsWith(`${name}=`))
      expect(cookie).toContain('HttpOnly')
      expect(cookie).toContain('Secure')
      expect(cookie).toContain('Max-Age=600')
    }
    expect(cookiesFrom(res).oauth_state).toBe(location.searchParams.get('state'))
  })
})

describe('GET /auth/google/callback', () => {
  it('email permitido cria utilizador e sessão, e /api/me devolve 200', async () => {
    const { res, session } = await loginOk({ email: 'ana@example.com', name: 'Ana', emailVerified: true })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/')
    expect(exchangeCalls).toHaveLength(1)
    expect(exchangeCalls[0]?.code).toBe('abc')
    expect(exchangeCalls[0]?.codeVerifier).toBeTruthy()

    const cookie = res.headers.getSetCookie().find((c) => c.startsWith('session='))!
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('Secure')
    expect(cookie).toContain('SameSite=Lax')
    expect(cookie).toContain('Path=/')
    expect(cookie).toContain(`Max-Age=${30 * 24 * 60 * 60}`)

    const rows = await db.select().from(users)
    expect(rows).toHaveLength(1)
    const user = only(rows)
    expect(user).toMatchObject({ email: 'ana@example.com', name: 'Ana' })
    expect(await db.select().from(sessions)).toHaveLength(1)

    const me = await request('/api/me', withSession(session))
    expect(me.status).toBe(200)
    expect(await me.json()).toEqual({ id: user.id, email: 'ana@example.com', name: 'Ana' })
  })

  it('guarda o hash do identificador da sessão, não o valor do cookie', async () => {
    const { session } = await loginOk({ email: 'ana@example.com', name: 'Ana', emailVerified: true })
    const row = only(await db.select().from(sessions))
    expect(row.id).not.toBe(session)
    expect(session).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  it('o mesmo email com maiúsculas diferentes da lista também entra e é guardado em minúsculas', async () => {
    const { res, session } = await loginOk({ email: 'MARIA@Example.COM', name: 'Maria', emailVerified: true })
    expect(res.status).toBe(302)
    const row = only(await db.select().from(users))
    expect(row.email).toBe('maria@example.com')
    expect((await request('/api/me', withSession(session))).status).toBe(200)
  })

  it('um segundo login reutiliza o utilizador existente', async () => {
    await login({ email: 'ana@example.com', name: 'Ana', emailVerified: true })
    await login({ email: 'Ana@example.com', name: 'Ana Silva', emailVerified: true })
    const rows = await db.select().from(users)
    expect(rows).toHaveLength(1)
    expect(only(rows).name).toBe('Ana Silva')
    expect(await db.select().from(sessions)).toHaveLength(2)
  })

  it('email fora da lista redireciona com nao_autorizado e não cria utilizador nem sessão', async () => {
    const { res, session } = await login({ email: 'intruso@example.com', name: 'Intruso', emailVerified: true })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/?login_error=nao_autorizado')
    expect(res.headers.getSetCookie().some((c) => c.startsWith('session=') && !c.includes('Max-Age=0'))).toBe(false)
    expect(session).toBeUndefined()
    expect(await db.select().from(users)).toHaveLength(0)
    expect(await db.select().from(sessions)).toHaveLength(0)
  })

  it('email permitido mas não verificado redireciona com email_nao_verificado e não cria utilizador nem sessão', async () => {
    const { res, session } = await login({ email: 'ana@example.com', name: 'Ana', emailVerified: false })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/?login_error=email_nao_verificado')
    expect(session).toBeUndefined()
    expect(await db.select().from(users)).toHaveLength(0)
    expect(await db.select().from(sessions)).toHaveLength(0)
  })

  it('state errado redireciona com estado_invalido sem trocar o código', async () => {
    profile = { email: 'ana@example.com', name: 'Ana', emailVerified: true }
    const { jar } = await startLogin()
    const res = await request('/auth/google/callback?code=abc&state=errado', { headers: { cookie: cookieHeader(jar) } })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/?login_error=estado_invalido')
    expect(exchangeCalls).toHaveLength(0)
    expect(await db.select().from(sessions)).toHaveLength(0)
  })

  it('sem cookies de início de sessão redireciona com estado_invalido', async () => {
    const res = await request('/auth/google/callback?code=abc&state=qualquer')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/?login_error=estado_invalido')
    expect(exchangeCalls).toHaveLength(0)
    expect(await db.select().from(sessions)).toHaveLength(0)
  })

  it('se o utilizador cancela o consentimento da Google redireciona com cancelado', async () => {
    const { location, jar } = await startLogin()
    const res = await request(`/auth/google/callback?error=access_denied&state=${location.searchParams.get('state')}`, {
      headers: { cookie: cookieHeader(jar) },
    })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/?login_error=cancelado')
    expect(exchangeCalls).toHaveLength(0)
    expect(await db.select().from(users)).toHaveLength(0)
    expect(await db.select().from(sessions)).toHaveLength(0)
  })

  it('outro erro enviado pela Google redireciona com falhou, sem refletir o texto recebido', async () => {
    const res = await request('/auth/google/callback?error=%3Cscript%3Ex%3C%2Fscript%3E&state=qualquer')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/?login_error=falhou')
    expect(await db.select().from(sessions)).toHaveLength(0)
  })

  it('redireciona com falhou quando a troca do código com a Google falha', async () => {
    const failing = createApp({
      exchangeGoogleCode: async () => {
        throw new Error('invalid_grant')
      },
    })
    const { location, jar } = await startLogin()
    const res = await failing.request(
      `http://example.com/auth/google/callback?code=abc&state=${location.searchParams.get('state')}`,
      { headers: { cookie: cookieHeader(jar) } },
      env,
    )
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/?login_error=falhou')
    expect(await db.select().from(users)).toHaveLength(0)
    expect(await db.select().from(sessions)).toHaveLength(0)
  })
})

describe('sessões', () => {
  it('sessão expirada devolve 401', async () => {
    const { session } = await loginOk({ email: 'ana@example.com', name: 'Ana', emailVerified: true })
    await db.update(sessions).set({ expiresAt: Date.now() - 1000 })
    const res = await request('/api/me', withSession(session))
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Sessão inválida ou expirada' })
  })

  it('cookie de sessão desconhecido devolve 401', async () => {
    const res = await request('/api/me', withSession('desconhecido'))
    expect(res.status).toBe(401)
  })

  it('/api/me sem sessão devolve 401', async () => {
    expect((await request('/api/me')).status).toBe(401)
  })

  it('/api/stores sem sessão devolve 401', async () => {
    const res = await request('/api/stores')
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Sessão inválida ou expirada' })
  })

  it('/api/health continua público', async () => {
    expect((await request('/api/health')).status).toBe(200)
  })

  it('logout apaga a sessão e o cookie deixa de servir', async () => {
    const { session } = await loginOk({ email: 'ana@example.com', name: 'Ana', emailVerified: true })
    const res = await request('/auth/logout', { method: 'POST', ...withSession(session) })
    expect(res.status).toBe(200)
    expect(await db.select().from(sessions)).toHaveLength(0)
    expect(cookiesFrom(res).session).toBe('')
    expect((await request('/api/me', withSession(session))).status).toBe(401)
    expect(await db.select().from(users).where(eq(users.email, 'ana@example.com'))).toHaveLength(1)
  })

  it('email removido de ALLOWED_EMAILS perde o acesso e a sessão é apagada', async () => {
    const { session } = await loginOk({ email: 'ana@example.com', name: 'Ana', emailVerified: true })
    expect((await request('/api/me', withSession(session))).status).toBe(200)

    const revoked = { ...env, ALLOWED_EMAILS: 'maria@example.com' }
    const res = await app.request('http://example.com/api/me', withSession(session), revoked)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Sessão inválida ou expirada' })
    expect(await db.select().from(sessions)).toHaveLength(0)
    expect((await request('/api/me', withSession(session))).status).toBe(401)
  })

  it('ALLOWED_EMAILS em falta nega o acesso sem lançar erro', async () => {
    const { session } = await loginOk({ email: 'ana@example.com', name: 'Ana', emailVerified: true })
    const missing = { ...env, ALLOWED_EMAILS: undefined }
    const res = await app.request('http://example.com/api/me', withSession(session), missing)
    expect(res.status).toBe(401)
  })

  it('logout sem sessão não falha', async () => {
    expect((await request('/auth/logout', { method: 'POST' })).status).toBe(200)
  })
})

describe('rotas desconhecidas', () => {
  it('/auth/* desconhecido devolve 404 JSON', async () => {
    const res = await request('/auth/nao-existe')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Não encontrado' })
  })

  it('/api/* desconhecido com sessão devolve 404 JSON', async () => {
    const { session } = await loginOk({ email: 'ana@example.com', name: 'Ana', emailVerified: true })
    const res = await request('/api/nao-existe', withSession(session))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Não encontrado' })
  })
})
