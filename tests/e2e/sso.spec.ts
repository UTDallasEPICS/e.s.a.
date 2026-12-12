import { SSO_EMAIL } from '../support/fakeSsoBroker'
import { expect, test } from './app'

// UTD SSO through the EPICS broker (a fake one on :3101, see tests/support/e2eServer.ts).
test('UTD SSO signs a new person in as a user awaiting approval', async ({ db, page }) => {
  await db.user.deleteMany({ where: { email: SSO_EMAIL } })
  // Someone else already holds the first-user admin seat.
  await db.user.upsert({
    where: { email: 'admin@example.com' },
    create: { name: 'Admin', email: 'admin@example.com', role: 'ADMIN', active: true },
    update: {},
  })
  await page.goto('/auth')
  await page.getByRole('link', { name: 'Sign in with UTD SSO' }).click()
  await expect(page).toHaveURL(/\/inactive$/)
  const user = await db.user.findFirstOrThrow({ where: { email: SSO_EMAIL } })
  expect(user).toMatchObject({
    name: 'Sso Tester',
    role: 'USER',
    active: false,
    emailVerified: true,
  })

  // Signing in again reuses the same user.
  await page.context().clearCookies()
  await page.goto('/api/auth/utd-sso/login')
  await expect(page).toHaveURL(/\/inactive$/)
  expect(await db.user.count({ where: { email: SSO_EMAIL } })).toBe(1)
})

test('UTD SSO refuses a callback this browser did not start', async ({ db, page }) => {
  const sessions = await db.session.count()
  await page.goto('/api/auth/utd-sso/callback?code=code-x&state=forged')
  await expect(page).toHaveURL(/\/auth\?error=sso_state$/)
  await expect(
    page.getByText('Your UTD sign-in expired or was started in another tab. Please try again.', {
      exact: true,
    })
  ).toBeVisible()
  expect(await db.session.count()).toBe(sessions)
})

test('a UTD SSO callback with no code (cancelled at UTD) shows the sign-in page, not an error', async ({
  page,
}) => {
  await page.goto('/api/auth/utd-sso/callback')
  await expect(page).toHaveURL(/\/auth\?error=sso_/)
  await expect(page.getByRole('button', { name: 'Email Me a Code' })).toBeVisible()
})
