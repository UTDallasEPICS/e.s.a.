import { prisma } from '#server/utils/prisma'

export interface SwapSide {
  studentId: string
  /** The team they're on now. */
  teamId: string
}

export class SwapError extends Error {}

// Trades two students between teams of the same semester and day. Everything is
// checked and written in one transaction, so a swap can't be left half done.
// New membership rows, like any other move: the page uses that to tell a placement
// has been touched since.
const swapStudents = async (a: SwapSide, b: SwapSide): Promise<void> => {
  if (a.studentId === b.studentId || a.teamId === b.teamId) {
    throw new SwapError('Pick two students on different teams.')
  }
  await prisma.$transaction(async (tx) => {
    const teams = await tx.team.findMany({ where: { id: { in: [a.teamId, b.teamId] } } })
    const [one, two] = teams
    if (!one || !two) throw new SwapError('One of these teams no longer exists.')
    if (one.semesterId !== two.semesterId || one.meetingDay !== two.meetingDay) {
      throw new SwapError('These teams are not on the same semester and day.')
    }
    const find = (side: SwapSide) =>
      tx.membership.findFirst({ where: { ...side, isMentor: false } })
    const [first, second] = [await find(a), await find(b)]
    if (!first || !second) {
      throw new SwapError('The board has changed since. Reload the page and try again.')
    }
    await tx.membership.deleteMany({ where: { id: { in: [first.id, second.id] } } })
    await tx.membership.createMany({
      data: [
        { studentId: a.studentId, teamId: b.teamId, locked: first.locked },
        { studentId: b.studentId, teamId: a.teamId, locked: second.locked },
      ],
    })
  })
}

export default { swapStudents }
