// The Workbench's rules, kept free of the page so they can be unit tested
// (tests/unit/workbench.test.ts). Staff can overrule any of these warnings.

export function ordinal(n: number) {
  if (n % 10 === 1 && n % 100 !== 11) return `${n}st`
  if (n % 10 === 2 && n % 100 !== 12) return `${n}nd`
  if (n % 10 === 3 && n % 100 !== 13) return `${n}rd`
  return `${n}th`
}

export type MoveDirection = 'better' | 'worse' | 'same'

/** Picks now and after a move; undefined = they didn't pick it, which is below any pick. */
export function moveDirection(now: number | undefined, after: number | undefined): MoveDirection {
  const a = after ?? Infinity
  const n = now ?? Infinity
  return a < n ? 'better' : a > n ? 'worse' : 'same'
}

/** Which preference colour a pick gets: 0 = 1st, 1 = 2nd, 2 = 3rd, 3 = 4th or lower, 4 = not picked. */
export function pickLevelIndex(rank: number | undefined) {
  return rank ? Math.min(rank, 4) - 1 : 4
}

export interface TeamRules {
  minSize: number
  maxSize: number
  min3200: number
  max3200: number
}

/** A team as it is before the move. */
export interface TeamCounts {
  name: string
  size: number
  count3200: number
}

export interface MovingStudent {
  firstName: string
  is3200: boolean
  locked: boolean
}

function lockedWarning(student: MovingStudent) {
  return `${student.firstName} is locked and stays locked on the new team`
}

/** Team size, the 3200 range, and moving someone staff locked in place. */
export function moveRuleWarnings(
  student: MovingStudent,
  from: TeamCounts,
  to: TeamCounts,
  rules: TeamRules
) {
  const warnings: string[] = []
  if (to.size + 1 > rules.maxSize)
    warnings.push(`${to.name} would have ${to.size + 1} members (max ${rules.maxSize})`)
  if (from.size - 1 < rules.minSize)
    warnings.push(`${from.name} would drop to ${from.size - 1} members (min ${rules.minSize})`)
  if (student.is3200) warnings.push(...shift3200Warnings(from, to, rules))
  if (student.locked) warnings.push(lockedWarning(student))
  return warnings
}

/** A swap leaves sizes alone; the 3200 counts change only when just one of the two is a 3200. */
export function swapRuleWarnings(
  a: MovingStudent,
  b: MovingStudent,
  teamA: TeamCounts,
  teamB: TeamCounts,
  rules: TeamRules
) {
  const warnings: string[] = []
  if (a.is3200 !== b.is3200)
    warnings.push(
      ...(a.is3200
        ? shift3200Warnings(teamA, teamB, rules)
        : shift3200Warnings(teamB, teamA, rules))
    )
  for (const student of [a, b]) if (student.locked) warnings.push(lockedWarning(student))
  return warnings
}

// One 3200 going from one team to the other.
function shift3200Warnings(from: TeamCounts, to: TeamCounts, rules: TeamRules) {
  const warnings: string[] = []
  if (from.count3200 - 1 < rules.min3200)
    warnings.push(`${from.name} would have ${from.count3200 - 1} 3200s (min ${rules.min3200})`)
  if (to.count3200 + 1 > rules.max3200)
    warnings.push(`${to.name} would have ${to.count3200 + 1} 3200s (max ${rules.max3200})`)
  return warnings
}

/**
 * Students on a different team than before, as studentId → the team they were on.
 * Someone with no team before isn't a move, and neither is a team that's gone now.
 */
export function placementChanges(
  before: Record<string, string>,
  now: { teamId: string; studentIds: string[] }[]
) {
  const teams = new Set(now.map((t) => t.teamId))
  const changes = new Map<string, { from: string; to: string }>()
  for (const { teamId, studentIds } of now) {
    for (const studentId of studentIds) {
      const from = before[studentId]
      if (from && from !== teamId && teams.has(from)) changes.set(studentId, { from, to: teamId })
    }
  }
  return changes
}
