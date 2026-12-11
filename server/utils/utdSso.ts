import { createHash } from 'node:crypto'
import type { BetterAuthPlugin } from 'better-auth'
import { createAuthEndpoint } from 'better-auth/api'
import { setSessionCookie } from 'better-auth/cookies'
import { generateRandomString } from 'better-auth/crypto'
import { z } from 'zod'

/**
 * Purpose
 * Sign in with UTD SSO through the EPICS auth broker (epics-sso, github.com/UTDallasEPICS/epics-sso).
 *
 * Inputs
 * - UTD_SSO_URL: the broker's base URL, e.g. https://epics-sso.utdallas.edu.
 * - UTD_SSO_INTERNAL_URL (optional): where this server reaches the broker for the code exchange,
 *   when the public URL does not work from inside the container. On epics-projects that is
 *   http://host.containers.internal:3000 (the host's public name resolves to itself, which a
 *   rootless container cannot reach).
 * - UTD_SSO_CLIENT_ID: this app's client id in the broker's allowed_clients.js (default "esa").
 * - The broker must list `${BETTER_AUTH_URL}/api/auth/utd-sso/callback` as this client's
 *   redirectGetCallback.
 *
 * Outputs
 * - GET /api/auth/utd-sso/login redirects to UTD sign-in.
 * - GET /api/auth/utd-sso/callback signs the person in (creating their user on first visit, so the
 *   usual first-user-is-admin and approval rules apply) and sends them to /database, or to /auth with
 *   ?error=… when anything does not check out.
 *
 * Pseudocode
 * login: new state + PKCE verifier → keep both in a short signed cookie → redirect to the broker.
 * callback: state matches the cookie → trade code + verifier for the profile → find or create the
 * user by email → start a session.
 */
const COOKIE = 'esa_utd_sso'
const TEN_MINUTES = 60 * 10

export const utdSso = () =>
  ({
    id: 'utd-sso',
    endpoints: {
      utdSsoLogin: createAuthEndpoint('/utd-sso/login', { method: 'GET' }, async (ctx) => {
        const broker = process.env.UTD_SSO_URL
        if (!broker) throw ctx.redirect('/auth?error=sso_not_configured')
        const state = generateRandomString(32)
        const verifier = generateRandomString(64)
        await ctx.setSignedCookie(COOKIE, `${state}~${verifier}`, ctx.context.secret, {
          httpOnly: true,
          secure: ctx.context.baseURL.startsWith('https://'),
          sameSite: 'lax', // the broker sends the browser back with a top-level GET
          path: '/',
          maxAge: TEN_MINUTES,
        })
        const url = new URL('/api/sso/login', broker)
        url.search = new URLSearchParams({
          client_id: clientId(),
          redirect_get_callback: callbackUrl(ctx.context.baseURL),
          state,
          code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        }).toString()
        throw ctx.redirect(url.toString())
      }),

      utdSsoCallback: createAuthEndpoint(
        '/utd-sso/callback',
        { method: 'GET', query: z.object({ code: z.string().optional(), state: z.string().optional() }) },
        async (ctx) => {
          const fail = (error: string) => ctx.redirect(`/auth?error=${error}`)
          const saved = await ctx.getSignedCookie(COOKIE, ctx.context.secret)
          ctx.setCookie(COOKIE, '', { path: '/', maxAge: 0 })
          const [state, verifier] = saved ? saved.split('~') : []
          if (!state || !verifier || state !== ctx.query.state) throw fail('sso_state')
          // Cancelled or denied at UTD: the broker comes back without a code.
          if (!ctx.query.code) throw fail('sso_failed')

          const res = await fetch(
            new URL('/api/sso/token', process.env.UTD_SSO_INTERNAL_URL || process.env.UTD_SSO_URL),
            {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                client_id: clientId(),
                redirect_get_callback: callbackUrl(ctx.context.baseURL),
                code: ctx.query.code,
                code_verifier: verifier,
              }),
            }
          ).catch(() => null)
          if (!res?.ok) {
            console.error(`[auth] UTD SSO token exchange failed: ${res?.status ?? 'no response'}`)
            throw fail('sso_failed')
          }
          const profile = (await res.json().catch(() => null)) as {
            email?: string
            displayName?: string
            firstName?: string
            lastName?: string
          } | null
          if (!profile) {
            console.error('[auth] UTD SSO token exchange returned something that is not JSON')
            throw fail('sso_failed')
          }
          const email = profile.email?.trim().toLowerCase()
          if (!email) throw fail('sso_no_email')
          const name =
            profile.displayName ||
            `${profile.firstName ?? ''} ${profile.lastName ?? ''}`.trim() ||
            email

          const adapter = ctx.context.internalAdapter
          const user =
            (await adapter.findUserByEmail(email))?.user ??
            (await adapter.createUser({ email, name, emailVerified: true }))
          if (!user) throw fail('sso_failed')
          const session = await adapter.createSession(user.id)
          if (!session) throw fail('sso_failed')
          await setSessionCookie(ctx, { session, user })
          throw ctx.redirect('/database')
        }
      ),
    },
  }) satisfies BetterAuthPlugin

const clientId = () => process.env.UTD_SSO_CLIENT_ID || 'esa'
// baseURL is BETTER_AUTH_URL plus Better Auth's /api/auth base path.
const callbackUrl = (baseURL: string) => `${baseURL}/utd-sso/callback`
