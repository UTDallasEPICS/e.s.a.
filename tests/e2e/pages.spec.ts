import { SEMESTER } from '../support/fixture'
import { expect, test } from './app'

// Every page loads without throwing and fits, on a computer and a phone.
const PAGES = [
  '/',
  '/database',
  '/database?section=students',
  '/database?section=projects',
  '/database?section=partners',
  '/database?section=insights',
  '/database?section=records',
  '/database?section=settings',
  '/automation',
  '/users',
  '/team-formation',
  `/team-formation?semester=${SEMESTER}&step=bids`,
  `/team-formation?semester=${SEMESTER}&step=teams&day=wednesday`,
  `/team-formation?semester=${SEMESTER}&step=finalize&day=wednesday`,
]
for (const [device, width] of [
  ['desktop', 1440],
  ['phone', 390],
] as const) {
  for (const url of PAGES) {
    test(`${device}: ${url}`, async ({ board, page }) => {
      await page.setViewportSize({ width, height: 900 })
      const failed: string[] = []
      page.on('response', (r) => r.status() >= 500 && failed.push(`${r.status()} ${r.url()}`))
      await page.goto(url)
      await page.waitForLoadState('networkidle')
      await board.expectNothingCutOff()
      expect(failed).toEqual([])
    })
  }
}

test('signed out, pages go to sign in and the API says no', async ({ page }) => {
  await page.goto('/database')
  await expect(page).toHaveURL(/\/auth$/)
  for (const [method, url] of [
    ['get', '/api/students'],
    ['post', '/api/team-formation/lock'],
    ['post', '/api/team-formation/swap'],
    ['get', '/api/team-formation/versions/x'],
  ] as const) {
    expect(
      (await page.request[method](url, method === 'post' ? { data: {} } : {})).status(),
      url
    ).toBe(401)
  }
})

test('the move and swap API refuse bad requests', async ({ board, page }) => {
  const before = await board.placements()
  const post = async (url: string, data: object) =>
    (await page.request.post(url, { data })).status()
  expect(await post('/api/team-formation/swap', {})).toBe(400)
  expect(
    await post('/api/team-formation/swap', {
      a: { studentId: 'x', teamId: 'y' },
      b: { studentId: 'z', teamId: 'w' },
    })
  ).toBe(409)
  expect(await post('/api/team-formation/lock', {})).toBe(400)
  expect(await post('/api/team-formation/lock', { teamId: 'nope', studentId: 'nope' })).toBe(404)
  expect((await page.request.get('/api/team-formation/versions/nope')).status()).toBe(404)
  expect(await board.placements()).toEqual(before)
})
