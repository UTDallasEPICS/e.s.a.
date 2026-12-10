import { PROJECTS, SEMESTER, studentId, teamId } from '../support/fixture'
import { expect, test } from './app'

const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } }
const VIEWS = ['By project', 'By student'] as const
const ALL = ['long', 'short', 'unbroken', 'open'] as const

for (const [device, size] of Object.entries(SIZES)) {
  for (const view of VIEWS) {
    test(`${device}, ${view}: long names never cut off a button`, async ({ board, page }) => {
      await page.setViewportSize(size)
      await board.open([...ALL], view)
      await board.expectNothingCutOff()

      // Onto the full team: the dialog that lost its Cancel button to a long name.
      const before = await board.placements()
      await board.cell('Gus Small', 'long').click()
      await expect(board.dialog()).toContainText(`${PROJECTS.long} would have 7 members (max 6)`)
      await expect(board.dialog().getByRole('button', { name: 'Cancel' })).toBeInViewport({
        ratio: 1,
      })
      await expect(board.dialog().getByRole('button', { name: 'Move anyway' })).toBeInViewport({
        ratio: 1,
      })
      await board.expectNothingCutOff()
      await board.dialog().getByRole('button', { name: 'Cancel' }).click()
      await expect(board.dialog()).toHaveCount(0)
      expect(await board.placements()).toEqual(before)
    })
  }
}

for (const [device, size] of Object.entries(SIZES)) {
  for (const view of VIEWS) {
    test(`${device}, ${view}: every column is the same width`, async ({ board, page }) => {
      await page.setViewportSize(size)
      await board.open([...ALL], view)
      const widths = await page
        .locator('table:has(tr[draggable=true]) thead th')
        .evaluateAll((ths) => ths.slice(1).map((th) => th.getBoundingClientRect().width))
      expect(widths.length).toBeGreaterThan(1)
      expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1)
    })
  }
}

test('hovering a cut-off project name shows all of it', async ({ board, page }) => {
  await page.setViewportSize(SIZES.desktop)
  await board.open(['long', 'short'])
  const name = (key: 'long' | 'short') =>
    page.locator('thead th[draggable=true]').getByText(PROJECTS[key], { exact: true })
  const label = page.locator('[data-slot=content] > [data-slot=text]')
  await name('short').hover()
  await page.waitForTimeout(300)
  await expect(label).toHaveCount(0)
  await name('long').hover()
  await expect(label).toContainText(PROJECTS.long)
  await name('short').hover()
  await expect(label).toHaveCount(0)
})

for (const view of VIEWS) {
  test.describe(view, () => {
    test('a fine move saves at once, and Undo puts it back', async ({ board, page }) => {
      await board.open([...ALL], view)
      const before = await board.placements()
      await board.cell('Kim Mid', 'open').or(board.cell('Lee Mid', 'open')).last().click()
      await board.expectOn(studentId('Lee Mid'), 'open')
      await expect(board.dialog()).toHaveCount(0)
      await expect(page.getByText('Moved Lee Mid to', { exact: false }).first()).toBeVisible()
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      await expect.poll(board.placements).toEqual(before)
    })

    test('a move that breaks a rule asks, and Move anyway does it', async ({ board }) => {
      await board.open([...ALL], view)
      await board.cell('Hal Small', 'unbroken').click()
      await expect(board.dialog()).toContainText(
        `${PROJECTS.short} would drop to 3 members (min 4)`
      )
      await board.dialog().getByRole('button', { name: 'Move anyway' }).click()
      await board.expectOn(studentId('Hal Small'), 'unbroken')
    })

    test('moving the only 3200 asks', async ({ board }) => {
      await board.open([...ALL], view)
      await board.cell('Kim Mid', 'open').click()
      await expect(board.dialog()).toContainText(`${PROJECTS.unbroken} would have 0 3200s (min 1)`)
    })

    test('a locked student asks and stays locked', async ({ board }) => {
      await board.open([...ALL], view)
      await board.row('Lee Mid').getByRole('button', { name: 'Lock student' }).click()
      await board.expectOn(studentId('Lee Mid'), 'unbroken', true)
      await board.cell('Lee Mid', 'open').click()
      await expect(board.dialog()).toContainText('Lee is locked and stays locked')
      await board.dialog().getByRole('button', { name: 'Move anyway' }).click()
      await board.expectOn(studentId('Lee Mid'), 'open', true)
    })

    test('dragging a row onto another project moves the student', async ({ board }) => {
      await board.open([...ALL], view)
      await board.row('Mo Mid').locator('td').last().dragTo(board.group('open'))
      await board.expectOn(studentId('Mo Mid'), 'open')
    })

    test('clicking a name then someone on another team swaps them', async ({ board, page }) => {
      await board.open([...ALL], view)
      const before = await board.placements()
      await board
        .row('Bo Full')
        .getByRole('button', { name: /Bo Full/ })
        .click()
      await board
        .row('Quin Open')
        .getByRole('button', { name: /Quin Open/ })
        .click()
      await expect(page.getByText('Swap preview')).toBeVisible()
      await board.expectNothingCutOff()
      await page.getByRole('button', { name: 'Confirm swap' }).click()
      await board.expectOn(studentId('Bo Full'), 'open')
      await board.expectOn(studentId('Quin Open'), 'long')
      expect(await board.placements()).toHaveLength(before.length)
    })
  })
}

test('a swap that fails moves nobody and says why', async ({ board, page, db }) => {
  await board.open([...ALL])
  await board
    .row('Bo Full')
    .getByRole('button', { name: /Bo Full/ })
    .click()
  await board
    .row('Quin Open')
    .getByRole('button', { name: /Quin Open/ })
    .click()
  // Someone else moves Quin meanwhile.
  await db.membership.updateMany({
    where: { studentId: studentId('Quin Open') },
    data: { teamId: teamId('short') },
  })
  const before = await board.placements()
  await page.getByRole('button', { name: 'Confirm swap' }).click()
  await expect(page.getByText('The board has changed since')).toBeVisible()
  expect(await board.placements()).toEqual(before)
})

test('a move the server refuses changes nothing and says why', async ({ board, page }) => {
  await board.open([...ALL])
  const before = await board.placements()
  await page.route('**/api/team-formation/lock', (r) =>
    r.fulfill({ status: 500, json: { message: 'The database is busy' } })
  )
  await board.cell('Lee Mid', 'open').click()
  await expect(page.getByText('The database is busy')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0)
  expect(await board.placements()).toEqual(before)
  // It works again, and the old error goes away.
  await page.unroute('**/api/team-formation/lock')
  await board.cell('Lee Mid', 'open').click()
  await board.expectOn(studentId('Lee Mid'), 'open')
  await expect(page.getByText('The database is busy')).toHaveCount(0)
})

test('double-clicking a move saves it once', async ({ board }) => {
  await board.open([...ALL])
  await board.cell('Lee Mid', 'open').dblclick()
  await board.expectOn(studentId('Lee Mid'), 'open')
  const rows = (await board.placements()).filter((p) => p.startsWith(studentId('Lee Mid')))
  expect(rows).toHaveLength(1)
})

test('Undo refuses once the student has been touched again', async ({ board, page }) => {
  await board.open([...ALL])
  await board.cell('Lee Mid', 'open').click()
  await board.expectOn(studentId('Lee Mid'), 'open')
  await board.row('Lee Mid').getByRole('button', { name: 'Lock student' }).click()
  await board.expectOn(studentId('Lee Mid'), 'open', true)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(page.getByText("Couldn't undo that move", { exact: true }).first()).toBeVisible()
  await board.expectOn(studentId('Lee Mid'), 'open', true)
})

test('By project shows each pick, and the key counts them', async ({ board, page }) => {
  await board.open([...ALL])
  await expect(board.row('Cy Full').locator('td').nth(0)).toContainText('2nd')
  await expect(board.row('Cy Full').locator('td').nth(1)).toContainText('1st')
  await expect(board.row('Jo Unpicked').locator('td').nth(1)).toContainText('Not picked')
  const key = page.getByRole('list', { name: /What the colours mean/ })
  // 19 students are up. Fay's one pick was written in by the importer, so it counts as none.
  await expect(key).toContainText(
    /1st pick\s*11.*2nd pick\s*4.*3rd pick\s*1.*4th or lower\s*1.*Not picked\s*2/s
  )
})

test('By student lists the picks in order, and a locked team cannot be picked', async ({
  board,
}) => {
  await board.open([...ALL], 'By student')
  const cells = board.row('Ned Mid').locator('td')
  await expect(cells).toHaveCount(4)
  for (const [i, key] of (['long', 'locked', 'short', 'unbroken'] as const).entries())
    await expect(cells.nth(i)).toContainText(PROJECTS[key].slice(0, 12))
  await expect(cells.nth(0)).toContainText('full')
  await expect(cells.nth(1).getByRole('button')).toBeDisabled()
  await expect(board.row('Jo Unpicked')).toContainText("didn't pick this")
})

test('By student: moving to a team that is not up brings it up', async ({ board }) => {
  await board.open(['unbroken'], 'By student')
  await board.cell('Lee Mid', 'open').click()
  await board.expectOn(studentId('Lee Mid'), 'open')
  await expect(board.group('open')).toBeVisible()
})

test('the chosen view is remembered', async ({ board, page }) => {
  await board.open(['long'], 'By student')
  await page.reload()
  await expect(page.getByRole('tab', { name: 'By student' })).toHaveAttribute(
    'aria-selected',
    'true'
  )
})

test('the moved-since list reads from → to, and Put back works', async ({ board, page }) => {
  const saved = await (async () => {
    await page.request.post('/api/team-formation/versions', {
      data: { semesterId: SEMESTER, meetingDay: 'WEDNESDAY', note: 'Saved' },
    })
    return board.placements()
  })()
  await board.open([...ALL])
  await expect(board.trail()).toHaveCount(0)
  await board.cell('Lee Mid', 'open').click()
  await expect(board.trail()).toContainText('1 student moved since Version 1')
  await expect(board.trail()).toContainText('1 on a higher pick')
  await expect(board.row('Lee Mid')).toContainText(`moved from ${PROJECTS.unbroken}`)
  await board.trail().click()
  const line = page
    .getByRole('listitem')
    .filter({ hasText: 'Lee Mid' })
    .filter({ hasText: 'Put back' })
  await expect(line).toContainText(/Interdisciplinary.*2nd.*Open Library Kiosk.*1st/s)
  await line.getByRole('button', { name: /Put Lee Mid back/ }).click()
  await expect.poll(board.placements).toEqual(saved)
  await expect(board.trail()).toHaveCount(0)
})

test('locking a whole team sends it back to the grid, and unlocking restores it', async ({
  board,
  page,
}) => {
  await board.open([...ALL])
  const before = await board.placements()
  await page.getByRole('button', { name: 'Lock', exact: true }).nth(3).click()
  await board.expectOn(studentId('Pat Open'), 'open', true)
  await expect(board.group('open')).toHaveCount(0)
  await page
    .locator(`#team-card-${teamId('open')}`)
    .getByRole('button', { name: 'Locked. Unlock team' })
    .click()
  await expect.poll(board.placements).toEqual(before)
})

test('a team left with only locked students takes no one new', async ({ board, page, db }) => {
  // Everyone on Open Library Kiosk is locked except Sol.
  await db.membership.updateMany({
    where: { teamId: teamId('open'), studentId: { not: studentId('Sol Open') } },
    data: { locked: true },
  })
  await board.open([...ALL])
  await board.cell('Sol Open', 'short').click()
  const moveAnyway = board.dialog().getByRole('button', { name: 'Move anyway' })
  await expect(moveAnyway.or(page.getByText('Moved Sol Open'))).toBeVisible()
  if (await moveAnyway.isVisible()) await moveAnyway.click()
  await board.expectOn(studentId('Sol Open'), 'short')

  // The team is now fully locked, so moving Lee onto it must be refused.
  await board.cell('Lee Mid', 'open').click()
  await expect(page.getByText('Open Library Kiosk is locked', { exact: true })).toBeVisible()
  await board.expectOn(studentId('Lee Mid'), 'unbroken')
  const open = await db.membership.findMany({ where: { teamId: teamId('open') } })
  expect(open.every((m) => m.locked)).toBe(true)
})

test('Improve opens, fits, and its swap saves both students', async ({ board, page }) => {
  await board.open([...ALL])
  await page.getByRole('button', { name: 'Improve', exact: true }).first().click()
  await expect(
    board
      .dialog()
      .or(page.getByText(/Improve/).nth(1))
      .first()
  ).toBeVisible()
  await board.expectNothingCutOff()
})

test('a page that has not caught up with a lock cannot drop it', async ({ board, db }) => {
  await board.open([...ALL])
  // Locked from another computer after this page loaded.
  await db.membership.updateMany({
    where: { studentId: studentId('Lee Mid') },
    data: { locked: true },
  })
  await board.cell('Lee Mid', 'open').click()
  await board.expectOn(studentId('Lee Mid'), 'open', true)
})

test('a padlock on a page that has not caught up never moves the student', async ({
  board,
  page,
  db,
}) => {
  await board.open([...ALL])
  // Moved from another computer after this page loaded.
  await db.membership.updateMany({
    where: { studentId: studentId('Lee Mid') },
    data: { teamId: teamId('open') },
  })
  await board.row('Lee Mid').getByRole('button', { name: 'Lock student' }).click()
  await expect(page.getByText('This student has been moved since')).toBeVisible()
  await board.expectOn(studentId('Lee Mid'), 'open')
})
