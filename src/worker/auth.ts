import { decodeIdToken, generateCodeVerifier, generateState, Google } from 'arctic'
import { and, eq, gt } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { Context, MiddlewareHandler } from 'hono'
import { sessions, users } from './db/schema'
import type { Env } from './env'
import { acceptInvites, activeMembership, ensureGroup, hasPendingInvite, isGuestMember } from './groups'

export type GoogleProfile = { email: string; name: string; emailVerified: boolean }

export type ExchangeGoogleCode = (env: Env, code: string, codeVerifier: string) => Promise<GoogleProfile>

export type SessionUser = { id: string; email: string; name: string }

export type AppBindings = { Bindings: Env; Variables: { user: SessionUser; groupId: string; groupRole: 'owner' | 'member' } }

const SESSION_COOKIE = 'session'
const STATE_COOKIE = 'oauth_state'
const VERIFIER_COOKIE = 'oauth_verifier'
const SESSION_SECONDS = 30 * 24 * 60 * 60
const OAUTH_COOKIE_SECONDS = 10 * 60

const cookieOptions = { httpOnly: true, secure: true, sameSite: 'Lax', path: '/' } as const

type LoginError = 'cancelado' | 'nao_autorizado' | 'email_nao_verificado' | 'estado_invalido' | 'falhou'

const loginFailure = (c: Context<AppBindings>, code: LoginError) => c.redirect(`/?login_error=${code}`)

const redirectUri = (env: Env) => `${env.APP_URL}/auth/google/callback`

export const exchangeGoogleCode: ExchangeGoogleCode = async (env, code, codeVerifier) => {
  const google = new Google(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, redirectUri(env))
  const tokens = await google.validateAuthorizationCode(code, codeVerifier)
  const claims = decodeIdToken(tokens.idToken()) as { email?: string; name?: string; email_verified?: boolean }
  if (!claims.email) throw new Error('O token da Google não traz email')
  return { email: claims.email, name: claims.name ?? claims.email, emailVerified: claims.email_verified === true }
}

export function isEmailAllowed(allowedEmails: string | undefined, email: string): boolean {
  const normalized = email.trim().toLowerCase()
  return (allowedEmails ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
    .includes(normalized)
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function hashSessionToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return toBase64Url(new Uint8Array(digest))
}

export const requireUser: MiddlewareHandler<AppBindings> = async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE)
  if (token) {
    const db = drizzle(c.env.DB)
    const tokenHash = await hashSessionToken(token)
    const [row] = await db
      .select({ id: users.id, email: users.email, name: users.name })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.id, tokenHash), gt(sessions.expiresAt, Date.now())))
    if (row && (isEmailAllowed(c.env.ALLOWED_EMAILS, row.email) || (await isGuestMember(db, row.id)))) {
      const membership = (await activeMembership(db, row.id)) ?? { groupId: (await ensureGroup(db, row.id)).groupId, role: 'owner' as const }
      c.set('user', row)
      c.set('groupId', membership.groupId)
      c.set('groupRole', membership.role)
      return next()
    }
    if (row) await db.delete(sessions).where(eq(sessions.id, tokenHash))
  }
  return c.json({ error: 'Sessão inválida ou expirada' }, 401)
}

export function authRoutes(deps: { exchangeGoogleCode: ExchangeGoogleCode }) {
  const routes = new Hono<AppBindings>()

  routes.get('/auth/google', (c) => {
    const google = new Google(c.env.GOOGLE_CLIENT_ID, c.env.GOOGLE_CLIENT_SECRET, redirectUri(c.env))
    const state = generateState()
    const codeVerifier = generateCodeVerifier()
    const url = google.createAuthorizationURL(state, codeVerifier, ['openid', 'email', 'profile'])
    setCookie(c, STATE_COOKIE, state, { ...cookieOptions, maxAge: OAUTH_COOKIE_SECONDS })
    setCookie(c, VERIFIER_COOKIE, codeVerifier, { ...cookieOptions, maxAge: OAUTH_COOKIE_SECONDS })
    return c.redirect(url.toString())
  })

  routes.get('/auth/google/callback', async (c) => {
    const state = c.req.query('state')
    const code = c.req.query('code')
    const storedState = getCookie(c, STATE_COOKIE)
    const codeVerifier = getCookie(c, VERIFIER_COOKIE)
    deleteCookie(c, STATE_COOKIE, cookieOptions)
    deleteCookie(c, VERIFIER_COOKIE, cookieOptions)

    const googleError = c.req.query('error')
    if (googleError) return loginFailure(c, googleError === 'access_denied' ? 'cancelado' : 'falhou')

    if (!state || !code || !storedState || !codeVerifier || state !== storedState) {
      return loginFailure(c, 'estado_invalido')
    }

    let profile: GoogleProfile
    try {
      profile = await deps.exchangeGoogleCode(c.env, code, codeVerifier)
    } catch {
      return loginFailure(c, 'falhou')
    }

    if (!profile.emailVerified) {
      return loginFailure(c, 'email_nao_verificado')
    }
    const db = drizzle(c.env.DB)
    const email = profile.email.trim().toLowerCase()
    const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email))
    const allowed =
      isEmailAllowed(c.env.ALLOWED_EMAILS, email) ||
      (await hasPendingInvite(db, email)) ||
      (existing !== undefined && (await isGuestMember(db, existing.id)))
    if (!allowed) {
      return loginFailure(c, 'nao_autorizado')
    }
    const userId = existing?.id ?? crypto.randomUUID()
    if (existing) {
      await db.update(users).set({ name: profile.name }).where(eq(users.id, userId))
    } else {
      await db.insert(users).values({ id: userId, email, name: profile.name })
    }
    await acceptInvites(db, userId, email)
    if (!(await activeMembership(db, userId))) await ensureGroup(db, userId)

    const token = toBase64Url(crypto.getRandomValues(new Uint8Array(32)))
    await db.insert(sessions).values({
      id: await hashSessionToken(token),
      userId,
      expiresAt: Date.now() + SESSION_SECONDS * 1000,
    })
    setCookie(c, SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_SECONDS })
    return c.redirect('/')
  })

  routes.post('/auth/logout', async (c) => {
    const token = getCookie(c, SESSION_COOKIE)
    if (token) {
      await drizzle(c.env.DB).delete(sessions).where(eq(sessions.id, await hashSessionToken(token)))
    }
    deleteCookie(c, SESSION_COOKIE, cookieOptions)
    return c.json({ ok: true })
  })

  return routes
}
