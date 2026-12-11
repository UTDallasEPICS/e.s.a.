import { spawnSync } from 'node:child_process'
import { SEMESTER, studentId, studentNames, teamId } from '../support/fixture'
import { expect, signIn, test } from './app'

const DAY = { semesterId: SEMESTER, meetingDay: 'WEDNESDAY' }
const hasSolver = spawnSync('python3', ['-c', 'import ortools']).status === 0

test.describe('Generate Teams', () => {
  test.skip(!hasSolver, 'needs Python with ortools')
  test.setTimeout(120_000)
  const config = {
    min_team_size: 4,
    max_team_size: 6,
    min_upperclass_per_project: 1,
    max_upperclass_per_project: 4,
  }

  test('places everyone once, in range, and twice in a row adds nobody', async ({
    board,
    page,
  }) => {
    const locked = (await board.placements()).filter((p) => p.endsWith('locked'))
    for (let run = 0; run < 2; run++) {
      const res = await page.request.post('/api/team-formation/generate', {
        data: { semesterId: SEMESTER, day: 'WEDNESDAY', config },
        timeout: 60_000,
      })
      expect(res.status(), await res.text()).toBe(200)
      const after = await board.placements()
      expect(after.map((p) => p.split(' ')[0]).sort()).toEqual(studentNames.map(studentId).sort())
      for (const p of locked) expect(after).toContain(p)
      const sizes = new Map<string, number>()
      for (const p of after) sizes.set(p.split(' ')[1]!, (sizes.get(p.split(' ')[1]!) ?? 0) + 1)
      for (const [team, size] of sizes) {
        expect(size, team).toBeGreaterThanOrEqual(4)
        expect(size, team).toBeLessThanOrEqual(6)
      }
    }
  })
})

test('versions: save, change, go back', async ({ board, page }) => {
  await board.open(['unbroken', 'open'])
  const before = await board.placements()
  await page.getByTitle('Version history').click()
  await page.getByRole('button', { name: 'Save as Version 1' }).click()
  await expect(page.getByRole('button', { name: 'Saved as Version 1' })).toBeVisible()
  await board.expectNothingCutOff()
  // The window ignores Escape for the moment it's still saving.
  await expect(async () => {
    await page.keyboard.press('Escape')
    await expect(board.dialog()).toHaveCount(0, { timeout: 500 })
  }).toPass()
  await board.cell('Lee Mid', 'open').click()
  await board.expectOn(studentId('Lee Mid'), 'open')
  await expect(page.getByTitle('Version history')).toContainText('Version 1 · edited')

  const list = await (
    await page.request.get('/api/team-formation/versions', { params: DAY })
  ).json()
  expect(list.versions).toHaveLength(1)
  const res = await page.request.post('/api/team-formation/versions/restore', {
    data: { id: list.versions[0].id, saveFirst: true },
  })
  expect(res.ok()).toBe(true)
  expect(await board.placements()).toEqual(before)
})

test('bid upload adds students and their picks, and again changes nothing', async ({
  board,
  page,
  db,
}) => {
  const row = {
    'Student Name': 'New Person',
    'SSO ID': 'new123',
    Classification: 'Junior',
    Enrollment: 'EPCS 2200',
    'School and Major': 'ECS::::Computer Science',
    Gender: 'Female',
    'Choice 1': 'Pond',
    'Choice 2': 'Open Library Kiosk',
  }
  for (let run = 0; run < 2; run++) {
    const res = await page.request.post('/api/team-formation/bids', {
      params: { ...DAY, fileName: 'bids.csv' },
      data: { rows: [row], csv: Object.keys(row).join(',') },
    })
    expect(res.status(), await res.text()).toBe(200)
    const people = await db.student.findMany({
      where: { netID: 'new123' },
      include: {
        Choices: { include: { Project: true }, orderBy: { rank: 'asc' } },
        Enrollments: true,
      },
    })
    expect(people).toHaveLength(1)
    expect(people[0]!.Choices.map((c) => c.Project.name)).toEqual(['Pond', 'Open Library Kiosk'])
    expect(people[0]!.Enrollments).toHaveLength(1)
  }
  expect((await board.placements()).length).toBeGreaterThanOrEqual(studentNames.length)
})

test('bid upload matches a student with no netID by email', async ({ board, page, db }) => {
  const base = {
    Classification: 'Junior',
    Enrollment: 'EPCS 2200',
    'School and Major': 'ECS::::Computer Science',
    'Choice 1': 'Pond',
  }
  const cases = [
    { email: 'no-netid-a@example.edu', row: { 'Student Name': 'No Id A', 'SSO ID': 'noid1' } },
    { email: 'no-netid-b@example.edu', row: { 'Student Name': 'No Id B' } },
  ]
  for (const { email, row } of cases) {
    const student = await db.student.create({
      data: { firstName: 'No', lastName: 'Id', email, netID: null },
    })
    const full = { ...base, ...row, 'Student Email': email }
    const res = await page.request.post('/api/team-formation/bids', {
      params: { ...DAY, fileName: 'bids.csv' },
      data: { rows: [full], csv: Object.keys(full).join(',') },
    })
    expect(res.status(), await res.text()).toBe(200)
    const people = await db.student.findMany({ where: { email }, include: { Choices: true } })
    expect(people.map((p) => p.id)).toEqual([student.id])
    expect(people[0]!.netID).toBeTruthy()
    expect(people[0]!.Choices).toHaveLength(1)
  }
})

test('finalize summary counts the board', async ({ board, page }) => {
  const res = await page.request.get('/api/team-formation/finalize-summary', {
    params: { semesterId: SEMESTER, day: 'WEDNESDAY' },
  })
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body.totals.students).toBe(studentNames.length)
  expect(body.totals.placed).toBe((await board.placements()).length)

  // Each check names who it is about and which teams to open, so Finalize can link to the fix.
  type Item = { label: string; note: string; teamIds?: string[] }
  const check = (id: string) =>
    body.checks.find((c: { id: string }) => c.id === id) as { status: string; items: Item[] }
  expect(check('placed').status).toBe('pass')
  expect(check('sizes').status).toBe('pass')
  expect(check('upperclass').status).toBe('pass')
  // Jo is on a project they never picked; Ned is on their 4th pick.
  const top3 = check('top3')
  expect(top3.status).toBe('warn')
  expect(top3.items.map((i) => i.label).sort()).toEqual(['Jo Unpicked', 'Ned Mid'])
  // "Compare teams" opens their team and the one they wanted.
  expect(top3.items.find((i) => i.label === 'Jo Unpicked')?.teamIds).toEqual([
    teamId('short'),
    teamId('open'),
  ])
  const noBid = check('nobid')
  expect(noBid.status).toBe('warn')
  expect(noBid.items).toEqual([
    expect.objectContaining({ label: 'Fay Nobid', teamIds: [teamId('long')] }),
  ])
  // Mentors are assigned later, so they never count as a warning.
  expect(check('mentors').status).toBe('info')
  // The old "saved / locked / final" checks are gone: Make final does all three.
  expect(body.checks.map((c: { id: string }) => c.id)).not.toContain('locked')
  // Each team lists who is on it, for the Finalize team cards.
  type Row = { teamId: string; size: number; roster: { name: string; pick: string }[] }
  const short = body.teams.find((t: Row) => t.teamId === teamId('short')) as Row
  expect(short.roster).toHaveLength(short.size)
  expect(short.roster).toContainEqual(
    expect.objectContaining({ name: 'Jo Unpicked', pick: 'Not a pick' })
  )
})

test('Manage Teams: the top-3 line counts only students with a bid', async ({ board, page }) => {
  const res = await page.request.get('/api/team-formation/finalize-summary', {
    params: { semesterId: SEMESTER, day: 'WEDNESDAY' },
  })
  const { distribution: d } = await res.json()
  expect(d.noBid).toBeGreaterThan(0) // Fay has no bid, so she must be left out
  await page.goto(`/team-formation?semester=${SEMESTER}&step=teams&day=wednesday`)
  await expect(
    page.getByText(
      `${d.first + d.second + d.third} of ${d.bidders} students with a bid got a top-3 pick`
    )
  ).toBeVisible()
  await board.expectNothingCutOff()
})

test('Finalize: an information page, no checklist, and Show opens the team', async ({
  board,
  page,
}) => {
  await page.goto(`/team-formation?semester=${SEMESTER}&step=finalize&day=wednesday`)
  const card = page.locator(`[data-team="${teamId('short')}"]`)
  // Each team lists who is on it and which pick it was for them.
  await card.getByText('Jo Unpicked').waitFor()
  await expect(card.locator('li', { hasText: 'Jo Unpicked' })).toContainText('Not a pick')
  // The old checklist and its red flags are gone.
  await expect(page.locator('[data-check]')).toHaveCount(0)
  await expect(page.getByText('Fix before making it final')).toHaveCount(0)
  await expect(page.getByText('Worth a look')).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: 'Reviewed' })).toHaveCount(0)
  await board.expectNothingCutOff()

  await card.getByRole('button', { name: 'Show' }).click()
  await expect(page).toHaveURL(new RegExp(`step=teams.*bench=${teamId('short')}`))
  await expect(board.group('short')).toBeVisible()
})

test('records: add, edit and delete a partner, project and student', async ({
  board,
  page,
  db,
}) => {
  const api = page.request
  const partner = await (await api.post('/api/partners', { data: { name: 'New Partner' } })).json()
  const project = await (
    await api.post('/api/projects', {
      data: {
        name: 'New Project',
        description: 'd',
        type: 'BOTH',
        status: 'NEW',
        repoURL: '',
        partnerId: partner.id,
      },
    })
  ).json()
  const student = await (
    await api.post('/api/students', { data: { netID: 'zzz1', firstName: 'Zed', lastName: 'New' } })
  ).json()
  expect([partner.id, project.id, student.id].every(Boolean)).toBe(true)
  expect((await api.put(`/api/projects/${project.id}`, { data: { name: 'Renamed' } })).ok()).toBe(
    true
  )
  expect((await api.put(`/api/students/${student.id}`, { data: { firstName: 'Zoe' } })).ok()).toBe(
    true
  )
  expect((await db.project.findUnique({ where: { id: project.id } }))?.name).toBe('Renamed')
  expect((await db.student.findUnique({ where: { id: student.id } }))?.firstName).toBe('Zoe')
  for (const url of [
    `/api/students/${student.id}`,
    `/api/projects/${project.id}`,
    `/api/partners/${partner.id}`,
  ])
    expect((await api.delete(url)).ok(), url).toBe(true)
  expect(await db.student.count()).toBe(studentNames.length)
  expect(await board.placements()).toHaveLength(studentNames.length)
})

test('Students tab: an edit is saved', async ({ page, board, db }) => {
  await page.goto('/database?section=students')
  const row = page.locator('tbody tr').filter({ hasText: 'Ana Full' })
  await row.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.locator('label:has(span:text-is("Major")) input').fill('Data Science')
  await page.getByRole('button', { name: 'Save Changes' }).click()
  await expect
    .poll(
      async () =>
        (await db.enrollment.findFirst({ where: { studentId: studentId('Ana Full') } }))?.major
    )
    .toBe('Data Science')
  expect(await board.placements()).toContain(`${studentId('Ana Full')} ${teamId('long')}`)
})

test('light and dark can be switched and are remembered', async ({ page, board }) => {
  await board.open(['long'])
  await page.getByRole('button', { name: 'Light mode' }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/dark/)
})

test('Remove: hidden for every coordinator, kept in the database, and can be restored', async ({
  page,
  board,
  db,
  browser,
}) => {
  const ana = (p: typeof page) => p.locator('tbody tr').filter({ hasText: 'Ana Full' })
  await page.goto('/database?section=students')
  await ana(page).getByRole('button', { name: 'Remove', exact: true }).click()
  await ana(page).getByRole('button', { name: 'Confirm' }).click()
  await expect(ana(page)).toHaveCount(0)
  await expect(page.getByText('Ana Full moved to Recovery', { exact: true })).toBeVisible()
  expect(await db.student.count({ where: { id: studentId('Ana Full') } })).toBe(1)

  // A second coordinator, in a separate browser with nothing stored, sees it removed too.
  const other = await browser.newContext({ baseURL: process.env.E2E_URL })
  const second = await other.newPage()
  await signIn(second, db)
  await second.goto('/database?section=students')
  await expect(second.locator('tbody tr').filter({ hasText: 'Bo' }).first()).toBeVisible()
  await expect(ana(second)).toHaveCount(0)

  // They restore it; the first coordinator sees it back after a reload.
  await second.goto('/database?section=settings')
  const item = second.locator('.recovery-row').filter({ hasText: 'Ana Full' })
  await item.getByRole('button', { name: 'Restore' }).click()
  await item.getByRole('button', { name: 'Confirm' }).click()
  await expect(second.locator('.recovery-row').filter({ hasText: 'Ana Full' })).toHaveCount(0)
  await other.close()
  await page.reload()
  await expect(ana(page)).toHaveCount(1)
})

test('Recovery list: signed-out, malformed and out-of-date saves are refused', async ({
  page,
  board,
  playwright,
}) => {
  const signedOut = await playwright.request.newContext({ baseURL: process.env.E2E_URL })
  expect((await signedOut.get('/api/database/recovery')).status()).toBe(401)
  await signedOut.dispose()

  const put = (data: unknown) => page.request.put('/api/database/recovery', { data })
  const empty = { items: [], removals: [] }
  expect((await put({ list: { items: [null], removals: [] } })).status()).toBe(400)
  expect(
    (
      await put({
        list: { items: [{ key: 'x', type: 'team', record: { id: 'x' } }], removals: [] },
      })
    ).status()
  ).toBe(400)
  const { savedAt } = await (await page.request.get('/api/database/recovery')).json()
  expect((await put({ list: empty, baseSavedAt: savedAt })).status()).toBe(200)
  // Saving again from the same (now old) copy must not overwrite the newer save.
  expect((await put({ list: empty, baseSavedAt: savedAt })).status()).toBe(409)
})
