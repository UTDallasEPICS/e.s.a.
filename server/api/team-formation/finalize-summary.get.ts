/**
 * GET /api/team-formation/finalize-summary?semesterId=&day=WEDNESDAY|THURSDAY&minTeamSize=4&maxTeamSize=6&min3200=1
 *
 * Everything the Finalize step needs for one day, in one read-only call: the sign-off checklist
 * (each check lists the students or teams it is about, with the team to open on the Workbench),
 * a few totals for the banner, and one row per team for the summary CSV. Nothing is written. Same
 * rules as the board's own warnings (team size, 3200 coverage, "not top 3"), so this page never
 * disagrees with the Manage Teams cards.
 */
import {prisma} from '#server/utils/prisma'

type MeetingDay = 'WEDNESDAY' | 'THURSDAY'
// fail: fix before making it final. warn: worth a look. info: for later, not part of sign-off.
type CheckStatus = 'pass' | 'warn' | 'fail' | 'info'
interface CheckItem {
  label: string
  note: string
  /** Teams to open on the Workbench: the student's team, then the one they wanted. */
  teamIds?: string[]
}

const CLASS_LABEL: Record<string, string> = {EPCS_3200: '3200', EPCS_2200: '2200'}

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const semesterId = String(query.semesterId ?? '')
  const day = String(query.day ?? '') as MeetingDay
  const minTeamSize = Math.max(1, Math.floor(Number(query.minTeamSize) || 4))
  const maxTeamSize = Math.max(minTeamSize, Math.floor(Number(query.maxTeamSize) || 6))
  const min3200 = Math.max(0, Math.floor(Number(query.min3200 ?? 1)))

  if (!semesterId) throw createError({statusCode: 400, message: 'semesterId is required.'})
  if (day !== 'WEDNESDAY' && day !== 'THURSDAY') {
    throw createError({statusCode: 400, message: 'day must be WEDNESDAY or THURSDAY.'})
  }

  const students = await prisma.student.findMany({
    where: {isMentor: false, Enrollments: {some: {semesterId, meetingDay: day}}},
    include: {Choices: {where: {semesterId}}, Enrollments: {where: {semesterId}}},
  })
  const teams = await prisma.team.findMany({
    where: {semesterId, meetingDay: day},
    include: {Project: {include: {Partner: true}}, Memberships: {include: {Student: true}}},
  })

  const studentById = new Map(students.map((s) => [s.id, s] as const))
  const nameOf = (s: {firstName: string; lastName: string}) => `${s.firstName} ${s.lastName}`.trim()
  const classOf = (id: string) => CLASS_LABEL[studentById.get(id)?.Enrollments[0]?.class ?? ''] ?? '?'
  const rankOf = (studentId: string, projectId: string) =>
    studentById.get(studentId)?.Choices.find((c) => c.projectId === projectId)?.rank ?? null
  // No bid: marked so at import, or simply no picks this semester. Same rule as the Manage Teams
  // headline, so "students with a bid" is the same number on both pages.
  const isNoBid = (id: string) => {
    const s = studentById.get(id)
    return !!s?.Enrollments[0]?.noBid || !s?.Choices.length
  }
  const genderOf = (id: string) => studentById.get(id)?.Enrollments[0]?.gender

  // ── Placement outcomes ──────────────────────────────────────────────────────
  const placedProjectByStudent = new Map<string, {teamId: string; projectId: string; projectName: string}>()
  for (const t of teams) {
    for (const m of t.Memberships) {
      if (!m.isMentor) {
        placedProjectByStudent.set(m.studentId, {teamId: t.id, projectId: t.projectId, projectName: t.Project.name})
      }
    }
  }

  const dist = {first: 0, second: 0, third: 0, fourthOrLower: 0, noBid: 0}
  const attention: {
    studentId: string
    name: string
    className: string
    placedAt: string
    teamId: string
    pickLabel: string
    firstChoice: string | null
    firstChoiceTeamId: string | null
  }[] = []
  const noBidPlaced: {studentId: string; name: string; major: string; placedAt: string; teamId: string}[] = []
  const unplaced: {studentId: string; name: string; className: string; firstChoice: string | null; hasBid: boolean}[] = []
  const projectNameById = new Map(teams.map((t) => [t.projectId, t.Project.name] as const))
  const teamIdByProject = new Map(teams.map((t) => [t.projectId, t.id] as const))

  for (const s of students) {
    const sorted = s.Choices.slice().sort((a, b) => a.rank - b.rank)
    const firstChoice = sorted[0] ? (projectNameById.get(sorted[0].projectId) ?? null) : null
    const placed = placedProjectByStudent.get(s.id)
    if (!placed) {
      unplaced.push({studentId: s.id, name: nameOf(s), className: classOf(s.id), firstChoice, hasBid: sorted.length > 0})
      continue
    }
    if (isNoBid(s.id)) {
      dist.noBid++
      noBidPlaced.push({
        studentId: s.id,
        name: nameOf(s),
        major: s.Enrollments[0]?.major ?? '',
        placedAt: placed.projectName,
        teamId: placed.teamId,
      })
      continue
    }
    const rank = rankOf(s.id, placed.projectId)
    if (rank === 1) dist.first++
    else if (rank === 2) dist.second++
    else if (rank === 3) dist.third++
    else {
      dist.fourthOrLower++
      attention.push({
        studentId: s.id,
        name: nameOf(s),
        className: classOf(s.id),
        placedAt: placed.projectName,
        teamId: placed.teamId,
        pickLabel: rank ? `their #${rank} pick` : 'not one of their picks',
        firstChoice,
        firstChoiceTeamId: sorted[0] ? (teamIdByProject.get(sorted[0].projectId) ?? null) : null,
      })
    }
  }

  const placedCount = placedProjectByStudent.size
  const bidders = placedCount - dist.noBid
  const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0)

  // ── Per-team rows ───────────────────────────────────────────────────────────
  const teamRows = teams
    .map((t) => {
      const members = t.Memberships.filter((m) => !m.isMentor)
      const mentors = t.Memberships.filter((m) => m.isMentor).map((m) => nameOf(m.Student))
      const count3200 = members.filter((m) => classOf(m.studentId) === '3200').length
      const gotTop3 = members.filter((m) => {
        if (isNoBid(m.studentId)) return false
        const r = rankOf(m.studentId, t.projectId)
        return !!r && r <= 3
      }).length
      const firstPicks = members.filter((m) => !isNoBid(m.studentId) && rankOf(m.studentId, t.projectId) === 1).length
      // Who is on the team, for the Finalize roster: their class and which pick this team was.
      const roster = members
        .map((m) => {
          const r = rankOf(m.studentId, t.projectId)
          return {
            name: nameOf(m.Student),
            className: classOf(m.studentId),
            pick: isNoBid(m.studentId) ? 'No bid' : r ? `Pick ${r}` : 'Not a pick',
          }
        })
        .sort((a, b) => a.name.localeCompare(b.name))
      const women = members.filter((m) => genderOf(m.studentId) === 'FEMALE').length
      const men = members.filter((m) => genderOf(m.studentId) === 'MALE').length
      const warnings: string[] = []
      if (members.length) {
        if (members.length < minTeamSize) warnings.push(`Too small (${members.length}, needs ${minTeamSize})`)
        if (members.length > maxTeamSize) warnings.push(`Too big (${members.length}, max ${maxTeamSize})`)
        if (count3200 < min3200) warnings.push(count3200 ? `Only ${count3200} × 3200` : 'No 3200 student')
        if (!mentors.length) warnings.push('No mentor yet')
      }
      return {
        teamId: t.id,
        projectName: t.Project.name,
        partnerName: t.Project.Partner.name,
        size: members.length,
        roster,
        count3200,
        mentors,
        firstPicks,
        gotTop3,
        locked: members.length > 0 && members.every((m) => m.locked),
        women,
        men,
        warnings,
      }
    })
    .sort((a, b) => a.projectName.localeCompare(b.projectName))

  const activeTeams = teamRows.filter((t) => t.size > 0)
  const sizeProblems = activeTeams.filter((t) => t.size < minTeamSize || t.size > maxTeamSize)
  const no3200 = activeTeams.filter((t) => t.count3200 < min3200)
  const noMentor = activeTeams.filter((t) => !t.mentors.length)
  // A team of 3+ where one student is the only woman or the only man. The solver tries to avoid
  // this, but a manual move can bring it back.
  const aloneByGender = activeTeams.filter((t) => t.size >= 3 && (t.women === 1 || t.men === 1))

  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  const check = (id: string, label: string, status: CheckStatus, detail: string, items: CheckItem[] = []) => ({
    id,
    label,
    status,
    detail,
    items,
  })
  const checks = [
    check(
      'placed',
      'Every student has a team',
      unplaced.length ? 'fail' : 'pass',
      unplaced.length
        ? `${plural(unplaced.length, 'student is', 'students are')} not on a team. Place them in Manage Teams.`
        : `All ${students.length} students are placed.`,
      unplaced.map((u) => ({
        label: u.name,
        note: `${u.className} · ${u.firstChoice ? `wanted ${u.firstChoice}` : u.hasBid ? 'no usable pick' : 'no bid'}`,
      }))
    ),
    check(
      'sizes',
      `Every team has ${minTeamSize} to ${maxTeamSize} students`,
      sizeProblems.length ? 'fail' : 'pass',
      sizeProblems.length
        ? `${plural(sizeProblems.length, 'team is', 'teams are')} outside the range.`
        : 'Every team is within the range.',
      sizeProblems.map((t) => ({
        label: t.projectName,
        note: t.size < minTeamSize ? `${t.size} students, needs ${minTeamSize - t.size} more` : `${t.size} students, ${t.size - maxTeamSize} too many`,
        teamIds: [t.teamId],
      }))
    ),
    check(
      'upperclass',
      min3200 ? `Every team has ${min3200 === 1 ? 'a' : min3200} 3200 student${min3200 === 1 ? '' : 's'}` : '3200 coverage',
      min3200 && no3200.length ? 'fail' : 'pass',
      min3200 && no3200.length
        ? `${plural(no3200.length, 'team is', 'teams are')} short on 3200 students.`
        : 'Every team meets the 3200 rule.',
      min3200
        ? no3200.map((t) => ({
            label: t.projectName,
            note: t.count3200 ? `${t.count3200} of ${min3200} needed` : 'no 3200 student',
            teamIds: [t.teamId],
          }))
        : []
    ),
    check(
      'top3',
      'Students with a bid are on a top-3 pick',
      attention.length ? 'warn' : 'pass',
      attention.length
        ? `${plural(attention.length, 'student is', 'students are')} on a 4th pick or lower (${pct(attention.length, bidders)}% of bidders). Check a swap can't do better.`
        : 'Everyone with a bid got one of their top three.',
      attention.map((a) => ({
        label: a.name,
        note: `on ${a.placedAt} (${a.pickLabel})${a.firstChoice ? ` · wanted ${a.firstChoice}` : ''}`,
        teamIds: a.firstChoiceTeamId && a.firstChoiceTeamId !== a.teamId ? [a.teamId, a.firstChoiceTeamId] : [a.teamId],
      }))
    ),
    check(
      'nobid',
      'No-bid students fit where they were placed',
      noBidPlaced.length ? 'warn' : 'pass',
      noBidPlaced.length
        ? `${plural(noBidPlaced.length, 'student', 'students')} didn't bid and ${noBidPlaced.length === 1 ? 'was' : 'were'} placed by major. Confirm each fits.`
        : 'Every student submitted a bid.',
      noBidPlaced.map((n) => ({
        label: n.name,
        note: `${n.major || 'no major'} · on ${n.placedAt}`,
        teamIds: [n.teamId],
      }))
    ),
    check(
      'gender',
      'No one is the only woman or only man on a team',
      aloneByGender.length ? 'warn' : 'pass',
      aloneByGender.length
        ? `${plural(aloneByGender.length, 'team has', 'teams have')} one student on their own by gender.`
        : 'No team leaves one student on their own by gender.',
      aloneByGender.map((t) => ({
        label: t.projectName,
        note: t.women === 1 ? `1 woman, ${t.men} men` : `1 man, ${t.women} women`,
        teamIds: [t.teamId],
      }))
    ),
    check(
      'mentors',
      'Mentors',
      noMentor.length ? 'info' : 'pass',
      noMentor.length
        ? `${plural(noMentor.length, 'team has', 'teams have')} no mentor yet. Mentors are assigned after teams are final, so this doesn't block anything.`
        : 'Every team has a mentor.',
      noMentor.map((t) => ({label: t.projectName, note: 'no mentor yet', teamIds: [t.teamId]}))
    ),
  ]

  return {
    day,
    minTeamSize,
    maxTeamSize,
    min3200,
    totals: {
      students: students.length,
      placed: placedCount,
      unplaced: unplaced.length,
      teams: activeTeams.length,
      projects: teamRows.length,
      avgTeamSize: activeTeams.length ? Math.round((placedCount / activeTeams.length) * 10) / 10 : 0,
      with3200: activeTeams.length - no3200.length,
      mentored: activeTeams.length - noMentor.length,
    },
    distribution: {
      ...dist,
      bidders,
      firstPct: pct(dist.first, bidders),
      topTwoPct: pct(dist.first + dist.second, bidders),
      topThreePct: pct(dist.first + dist.second + dist.third, bidders),
    },
    checks,
    teams: teamRows,
    unplaced: unplaced.sort((a, b) => a.name.localeCompare(b.name)),
    attention: attention.sort((a, b) => a.name.localeCompare(b.name)),
  }
})
