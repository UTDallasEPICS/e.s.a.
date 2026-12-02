import type { PrismaClient } from '../../prisma/generated/client'

// A made-up semester with the shapes that have broken the board: very long project
// names, a full team, a team at the minimum, a locked team, 3200s, a student with no
// bid, and one on a project they never picked.

export const PROJECTS = {
  long: 'Connected Rehabilitation, A Comprehensive Therapy Management and Scheduling Platform for Families',
  unbroken: 'Interdisciplinary-Telecommunications-Infrastructure-Modernization',
  short: 'Pond',
  locked: 'Locked Garden Sensor Network',
  open: 'Open Library Kiosk',
} as const
type Key = keyof typeof PROJECTS

// Who starts where. picks are in order; 3200s are marked.
const STUDENTS: { name: string; on: Key; picks: Key[]; is3200?: boolean; noBid?: boolean }[] = [
  { name: 'Ana Full', on: 'long', picks: ['long', 'short', 'open'], is3200: true },
  { name: 'Bo Full', on: 'long', picks: ['long', 'open', 'short'] },
  { name: 'Cy Full', on: 'long', picks: ['short', 'long', 'open'] },
  { name: 'Di Full', on: 'long', picks: ['short', 'open', 'long'] },
  { name: 'Ed Full', on: 'long', picks: ['long'] },
  { name: 'Fay Nobid', on: 'long', picks: ['long'], noBid: true },
  { name: 'Gus Small', on: 'short', picks: ['short', 'long', 'open'], is3200: true },
  { name: 'Hal Small', on: 'short', picks: ['short', 'unbroken'] },
  { name: 'Ida Small', on: 'short', picks: ['unbroken', 'short'] },
  { name: 'Jo Unpicked', on: 'short', picks: ['open', 'long'] },
  { name: 'Kim Mid', on: 'unbroken', picks: ['unbroken', 'open', 'short'], is3200: true },
  { name: 'Lee Mid', on: 'unbroken', picks: ['open', 'unbroken', 'locked'] },
  { name: 'Mo Mid', on: 'unbroken', picks: ['unbroken', 'short'] },
  { name: 'Ned Mid', on: 'unbroken', picks: ['long', 'locked', 'short', 'unbroken'] },
  { name: 'Oz Mid', on: 'unbroken', picks: ['unbroken', 'locked'] },
  { name: 'Pat Open', on: 'open', picks: ['open', 'short'], is3200: true },
  { name: 'Quin Open', on: 'open', picks: ['open', 'long'] },
  { name: 'Rae Open', on: 'open', picks: ['unbroken', 'open'] },
  { name: 'Sol Open', on: 'open', picks: ['open'] },
  { name: 'Tia Locked', on: 'locked', picks: ['locked'], is3200: true },
  { name: 'Uma Locked', on: 'locked', picks: ['locked'] },
  { name: 'Val Locked', on: 'locked', picks: ['locked'] },
  { name: 'Wes Locked', on: 'locked', picks: ['locked'] },
]

export const SEMESTER = 'semester-test'
export const teamId = (key: Key) => `team-${key}`
export const studentId = (name: string) => `student-${name.split(' ')[0]!.toLowerCase()}`
export const studentNames = STUDENTS.map((s) => s.name)

/** Empties every program table and puts the semester back exactly as above. */
export async function resetFixture(prisma: PrismaClient) {
  await prisma.teamVersion.deleteMany()
  await prisma.membership.deleteMany()
  await prisma.choice.deleteMany()
  await prisma.enrollment.deleteMany()
  await prisma.team.deleteMany()
  await prisma.project.deleteMany()
  await prisma.contact.deleteMany()
  await prisma.partner.deleteMany()
  await prisma.student.deleteMany()
  await prisma.semester.deleteMany()

  await prisma.semester.create({ data: { id: SEMESTER, year: 2030, season: 'FALL' } })
  await prisma.partner.create({ data: { id: 'partner', name: 'Test Partner' } })
  for (const [key, name] of Object.entries(PROJECTS)) {
    await prisma.project.create({
      data: {
        id: `project-${key}`,
        name,
        description: '',
        type: 'SOFTWARE',
        status: 'NEW',
        repoURL: '',
        partnerId: 'partner',
        Teams: {
          create: { id: teamId(key as Key), semesterId: SEMESTER, meetingDay: 'WEDNESDAY' },
        },
      },
    })
  }
  for (const s of STUDENTS) {
    const [firstName, lastName] = s.name.split(' ') as [string, string]
    await prisma.student.create({
      data: {
        id: studentId(s.name),
        netID: studentId(s.name),
        firstName,
        lastName,
        Enrollments: {
          create: {
            semesterId: SEMESTER,
            gender: 'OTHER',
            major: 'CS',
            year: 'JUNIOR',
            class: s.is3200 ? 'EPCS_3200' : 'EPCS_2200',
            meetingDay: 'WEDNESDAY',
            noBid: !!s.noBid,
          },
        },
        Choices: {
          create: s.picks.map((key, i) => ({
            rank: i + 1,
            projectId: `project-${key}`,
            semesterId: SEMESTER,
          })),
        },
        Memberships: { create: { teamId: teamId(s.on), locked: s.on === 'locked' } },
      },
    })
  }
}

/** Who is where, with locks: the thing no test may change by accident. */
export async function placements(prisma: PrismaClient) {
  const rows = await prisma.membership.findMany({
    select: { studentId: true, teamId: true, locked: true },
    orderBy: { studentId: 'asc' },
  })
  return rows.map((r) => `${r.studentId} ${r.teamId}${r.locked ? ' locked' : ''}`)
}
