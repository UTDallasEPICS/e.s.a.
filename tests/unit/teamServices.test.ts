import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '#server/utils/prisma'
import teamSwapService from '#server/services/teamSwapService'
import teamVersionService from '#server/services/teamVersionService'
import { assertTestDatabase } from '../support/testDatabase'
import { placements, resetFixture, SEMESTER, studentId, teamId } from '../support/fixture'

const ana = { studentId: studentId('Ana Full'), teamId: teamId('long') }
const hal = { studentId: studentId('Hal Small'), teamId: teamId('short') }
const DAY = 'WEDNESDAY' as const

beforeEach(async () => {
  assertTestDatabase()
  await resetFixture(prisma)
})
afterAll(() => prisma.$disconnect())

describe('swapStudents', () => {
  it('trades two students and keeps each one’s lock', async () => {
    await prisma.membership.updateMany({ where: ana, data: { locked: true } })
    const before = await placements(prisma)
    await teamSwapService.swapStudents(ana, hal)
    const after = await placements(prisma)
    expect(after).toContain(`${ana.studentId} ${hal.teamId} locked`)
    expect(after).toContain(`${hal.studentId} ${ana.teamId}`)
    expect(after.filter((r) => !before.includes(r))).toHaveLength(2)
    expect(after).toHaveLength(before.length)
  })
  it('swapping back restores the board', async () => {
    const before = await placements(prisma)
    await teamSwapService.swapStudents(ana, hal)
    await teamSwapService.swapStudents(
      { ...ana, teamId: hal.teamId },
      { ...hal, teamId: ana.teamId }
    )
    expect(await placements(prisma)).toEqual(before)
  })
  it.each([
    ['a student who has since moved', { ...ana, teamId: teamId('open') }, hal],
    ['a student that does not exist', { ...ana, studentId: 'nobody' }, hal],
    ['a team that does not exist', { ...ana, teamId: 'nowhere' }, hal],
    ['the same student twice', ana, { ...ana, teamId: hal.teamId }],
    ['two students on one team', ana, { studentId: studentId('Bo Full'), teamId: ana.teamId }],
  ])('refuses %s and changes nothing', async (_, a, b) => {
    const before = await placements(prisma)
    await expect(teamSwapService.swapStudents(a, b)).rejects.toThrow()
    expect(await placements(prisma)).toEqual(before)
  })
  it('refuses teams on different days', async () => {
    await prisma.team.update({ where: { id: hal.teamId }, data: { meetingDay: 'THURSDAY' } })
    await expect(teamSwapService.swapStudents(ana, hal)).rejects.toThrow(/same semester and day/)
  })
  it('changes nothing when the save itself fails halfway', async () => {
    // Hal already mentors Ana's team, so writing the second half breaks the unique key.
    await prisma.membership.create({
      data: { studentId: hal.studentId, teamId: ana.teamId, isMentor: true },
    })
    const before = await placements(prisma)
    await expect(teamSwapService.swapStudents(ana, hal)).rejects.toThrow()
    expect(await placements(prisma)).toEqual(before)
  })
})

describe('team versions', () => {
  it('getPlacements returns where a version had everyone', async () => {
    const v = await teamVersionService.saveVersion(SEMESTER, DAY, 'Saved')
    await teamSwapService.swapStudents(ana, hal)
    const saved = await teamVersionService.getPlacements(v!.id)
    expect(saved?.[ana.studentId]).toBe(ana.teamId)
    expect(Object.keys(saved!)).toHaveLength(23)
  })
  it('getPlacements is null for a version that is gone', async () => {
    expect(await teamVersionService.getPlacements('nope')).toBeNull()
  })
  it('does not save the same board twice', async () => {
    expect(await teamVersionService.saveVersion(SEMESTER, DAY, 'one')).not.toBeNull()
    expect(await teamVersionService.saveVersion(SEMESTER, DAY, 'two')).toBeNull()
  })
  it('going back restores the board and keeps the edits as a version', async () => {
    const v = await teamVersionService.saveVersion(SEMESTER, DAY, 'Saved')
    const before = await placements(prisma)
    await teamSwapService.swapStudents(ana, hal)
    await teamVersionService.restoreVersion(v!.id)
    expect(await placements(prisma)).toEqual(before)
    expect((await teamVersionService.listVersions(SEMESTER, DAY)).versions).toHaveLength(2)
  })
  it('final locks everyone, and not final puts the old locks back', async () => {
    const before = await placements(prisma)
    const v = await teamVersionService.saveVersion(SEMESTER, DAY, 'Saved')
    await teamVersionService.markFinal(v!.id)
    expect((await placements(prisma)).every((p) => p.endsWith(' locked'))).toBe(true)
    await teamVersionService.unmarkFinal(v!.id)
    expect(await placements(prisma)).toEqual(before)
  })
})
