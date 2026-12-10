import { join } from 'node:path'
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3'
import { test as base, expect, type Page } from '@playwright/test'
import { PrismaClient } from '../../prisma/generated/client'
import { placements, PROJECTS, resetFixture, SEMESTER, teamId } from '../support/fixture'
import { assertTestDatabase, TMP } from '../support/testDatabase'

process.env.DATABASE_URL = `file:${join(TMP, 'e2e.db')}`
const EMAIL = 'tester@example.com'

type Key = keyof typeof PROJECTS

/** A signed-in page on a fresh fixture. Fails if the page itself throws. */
export const test = base.extend<{ board: Board; db: PrismaClient }>({
  db: async ({}, use) => {
    assertTestDatabase()
    const db = new PrismaClient({
      adapter: new PrismaBetterSqlite3({ url: process.env.DATABASE_URL! }),
    })
    await resetFixture(db)
    await use(db)
    await db.$disconnect()
  },
  board: async ({ page, db }, use) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await signIn(page, db)
    await use(new Board(page, db))
    expect(errors, 'errors thrown by the page').toEqual([])
  },
})
export { expect }

export async function signIn(page: Page, db: PrismaClient) {
  const origin = process.env.E2E_URL!
  const headers = { origin }
  await page.request.post('/api/auth/email-otp/send-verification-otp', {
    data: { email: EMAIL, type: 'sign-in' },
    headers,
  })
  const row = await db.verification.findFirst({
    where: { identifier: { contains: EMAIL } },
    orderBy: { createdAt: 'desc' },
  })
  const otp = row?.value.split(':')[0]
  const res = await page.request.post('/api/auth/sign-in/email-otp', {
    data: { email: EMAIL, otp },
    headers,
  })
  expect(res.ok(), 'signed in').toBe(true)
}

export class Board {
  constructor(
    readonly page: Page,
    readonly db: PrismaClient
  ) {}
  placements = () => placements(this.db)

  async open(teams: Key[], view: 'By project' | 'By student' = 'By project') {
    const bench = teams.map(teamId).join(',')
    await this.page.goto(
      `/team-formation?semester=${SEMESTER}&step=teams&day=wednesday&bench=${bench}`
    )
    await this.page.waitForLoadState('networkidle')
    await this.page.getByRole('tab', { name: view }).click()
    await expect(this.page.getByRole('tab', { name: view })).toHaveAttribute(
      'aria-selected',
      'true'
    )
  }
  row = (name: string) => this.page.locator('tr[draggable=true]').filter({ hasText: name })
  cell = (name: string, project: Key) =>
    this.row(name).getByRole('button', { name: `Move to ${PROJECTS[project]}:` })
  group = (project: Key) =>
    this.page.locator('th[scope=colgroup]').filter({ hasText: PROJECTS[project] })
  dialog = () => this.page.getByRole('dialog')
  trail = () => this.page.getByRole('button', { name: /moved since Version/ })
  /** Waits until the database says so. */
  async expectOn(studentId: string, project: Key, locked = false) {
    const want = `${studentId} ${teamId(project)}${locked ? ' locked' : ''}`
    await expect.poll(this.placements).toContain(want)
  }
  /** Every visible button, and all text, stays inside its box and the window. */
  async expectNothingCutOff() {
    const bad = await this.page.evaluate(() => {
      const out: string[] = []
      // Inside something that scrolls sideways, being off to the side is fine.
      const scrolls = (el: Element | null): boolean =>
        !!el &&
        el !== document.body &&
        ((/auto|scroll/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth) ||
          scrolls(el.parentElement))
      const root = document.querySelector('[role=dialog]') ?? document.body
      const box = root === document.body ? null : root.getBoundingClientRect()
      for (const el of root.querySelectorAll('button, a[href], [role=tab]')) {
        if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue
        const r = el.getBoundingClientRect()
        if (!r.width || scrolls(el.parentElement)) continue
        const left = box?.left ?? 0
        const right = box?.right ?? innerWidth
        if (r.left < left - 1 || r.right > right + 1)
          out.push(`${el.textContent?.trim() || el.getAttribute('aria-label')} is cut off`)
      }
      if (document.documentElement.scrollWidth > innerWidth) out.push('the page scrolls sideways')
      return out
    })
    expect(bad).toEqual([])
  }
}
