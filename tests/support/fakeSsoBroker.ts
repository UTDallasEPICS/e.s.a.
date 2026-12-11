import { createHash } from 'node:crypto'
import { createServer } from 'node:http'

// Stands in for epics-sso (github.com/UTDallasEPICS/epics-sso) in the browser tests: /api/sso/login
// "signs in" SSO_EMAIL straight away and /api/sso/token checks PKCE like the real broker.
export const SSO_EMAIL = 'sso.tester@utdallas.edu'
const codes = new Map<string, { challenge: string; callback: string }>()

export function startFakeSsoBroker(port: number) {
  return createServer(async (req, res) => {
    const url = new URL(req.url!, `http://localhost:${port}`)
    if (url.pathname === '/api/sso/login') {
      const q = url.searchParams
      const code = `code-${codes.size}`
      codes.set(code, {
        challenge: q.get('code_challenge')!,
        callback: q.get('redirect_get_callback')!,
      })
      res.writeHead(302, {
        location: `${q.get('redirect_get_callback')}?code=${code}&state=${q.get('state')}`,
      })
      return res.end()
    }
    if (url.pathname === '/api/sso/token' && req.method === 'POST') {
      let body = ''
      for await (const chunk of req) body += chunk
      const { code, code_verifier, redirect_get_callback, client_id } = JSON.parse(body)
      const saved = codes.get(code)
      codes.delete(code)
      const ok =
        saved &&
        client_id === 'esa' &&
        saved.callback === redirect_get_callback &&
        createHash('sha256').update(code_verifier).digest('base64url') === saved.challenge
      res.writeHead(ok ? 200 : 400, { 'content-type': 'application/json' })
      return res.end(
        JSON.stringify(
          ok
            ? {
                displayName: 'Sso Tester',
                firstName: 'Sso',
                lastName: 'Tester',
                email: SSO_EMAIL.toUpperCase(),
              }
            : { error: 'Invalid' }
        )
      )
    }
    res.writeHead(404).end()
  }).listen(port)
}
