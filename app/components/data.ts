import { reactive, ref } from 'vue'
import type { EnrollmentRead } from '#server/services/enrollmentService'
import type { PartnerRead } from '#server/services/partnerService'
import type { ProjectRead } from '#server/services/projectService'
import type { SemesterRead } from '#server/services/semesterService'
import type { StudentRead } from '#server/services/studentService'

// The Database page's records, read from the real database. loadDatabase() (called in
// the browser only, never during SSR, where these arrays would be shared between
// requests) fills the arrays below in the shape the redesigned pages were built around.
// Semesters are keyed by a short code here ("FA26"); `recordId` is the database id.
//
// Some fields the redesign can show have nowhere to live in the database yet (race and
// ethnicity, status notes, project numbers, per-semester contacts). They stay empty and
// edits to them are not saved; see contentStore.ts.

export type Semester = {
  id: string
  recordId: string
  label: string
  year: number
  term: 'Fall' | 'Spring' | 'Summer'
}
export type Partner = {
  id: string
  name: string
  contact: string
  email: string
  phone: string
  directoryYear?: number
  activeProjects: number
}
export type ProjectStatusLabel = 'New' | 'In Progress' | 'Paused' | 'Completed' | 'Dropped'
export type Project = {
  id: string
  projectNumber?: number
  name: string
  partnerId: string
  type?: string
  status: ProjectStatusLabel | 'Active'
  description: string
  /** Skills the project needs. Team formation uses them to break ties. */
  skills: string[]
  /** Semesters with a team, oldest first. */
  semesters: string[]
  mentorName?: string
  mentorEmail?: string
  semesterDetails?: ProjectSemesterDetail[]
  completionSummary?: {
    workbookTitle: string
    workbookPartner: string
    semestersToCompletion: number | null
    semestersReported: number | null
  }
}
export type ProjectSemesterDetail = {
  semesterId: string
  contactName: string
  contactEmail: string
  contactPhone: string
  mentorName: string
  mentorEmail: string
  teamSkills?: string[]
  status?: Project['status']
  statuses?: Project['status'][]
  statusNote?: string
}
export type Course = 'EPCS 2200' | 'EPCS 3200'
export type StudentEnrollment = {
  gender: string
  major: string
  year: string
  class: string
  skills: string[]
  meetingDay: string
  courseEnrollment?: Course | null
  participationStatus?: 'Assigned' | 'Unassigned' | 'Exited Program'
  /** The database row for this semester's enrollment, used when saving. */
  enrollmentId?: string
}
export type Student = StudentEnrollment & {
  id: string
  name: string
  firstName: string
  lastName: string
  netID: string | null
  email: string
  raceEthnicity: string
  /** Semester of the latest enrollment, which the class details above come from. */
  enrollmentSemester?: string
  /** Enrolled semesters, oldest first. */
  semesters: string[]
  courseBySemester: Record<string, Course>
  projects: string[]
  isMentor: boolean
  statusNote?: string
  sourceSemester?: string
  enrollmentDetails?: Record<string, StudentEnrollment>
}
export type Team = {
  /** Database id of the team. */
  recordId: string
  projectId: string
  semesterId: string
  peerLeadId?: string
  studentIds: string[]
  mentorNames: string[]
  meetingDay?: string
  /** Membership row per non-mentor student, used when removing someone from a team. */
  membershipIds: Record<string, string>
}
export type Choice = { studentId: string; projectId: string; semesterId: string; rank: number }
export type OfficialDemographics = {
  course: string
  period: string
  ethnicity: Record<string, number>
  gender: Record<string, number>
}

// Official enrollment census supplied by the program for Fall 2025.
export const officialDemographics: OfficialDemographics[] = [
  {
    course: 'EPCS 2200',
    period: 'All Recorded Semesters',
    ethnicity: {
      'African-American': 66,
      'American Indian': 1,
      Asian: 763,
      Hispanic: 204,
      International: 176,
      'Two or more': 38,
      Other: 2,
      Unknown: 60,
      White: 246,
    },
    gender: { Male: 1059, Female: 513 },
  },
  {
    course: 'EPCS 3200',
    period: 'All Recorded Semesters',
    ethnicity: {
      'African-American': 24,
      'American Indian': 0,
      Asian: 133,
      Hispanic: 28,
      International: 25,
      'Two or more': 11,
      Other: 0,
      Unknown: 7,
      White: 38,
    },
    gender: { Male: 198, Female: 68 },
  },
  {
    course: 'EPCS 2200',
    period: 'Fall 2025',
    ethnicity: {
      'African-American': 5,
      'American Indian': 1,
      Asian: 55,
      Hispanic: 19,
      International: 17,
      'Two or more': 3,
      Other: 0,
      Unknown: 3,
      White: 16,
    },
    gender: { Male: 82, Female: 37 },
  },
  {
    course: 'EPCS 3200',
    period: 'Fall 2025',
    ethnicity: {
      'African-American': 4,
      'American Indian': 0,
      Asian: 18,
      Hispanic: 3,
      International: 4,
      'Two or more': 2,
      Other: 0,
      Unknown: 2,
      White: 1,
    },
    gender: { Male: 26, Female: 8 },
  },
]

export const semesters = reactive<Semester[]>([])
export const partners = reactive<Partner[]>([])
export const projects = reactive<Project[]>([])
export const students = reactive<Student[]>([])
export const choices = reactive<Choice[]>([])
export const teams = reactive<Team[]>([])
/** The newest semester with students in it, what the pages open on. */
export const latestSemesterId = ref('all')
/** Bumped after every load so pages can react to fresh records. */
export const databaseVersion = ref(0)
/** Rosters typed in from program spreadsheets. The database keeps teams as memberships, so this stays empty. */
export const officialProjectRosters = reactive<Record<string, { name: string; major: string }[]>>(
  {}
)
export const getOfficialProjectRoster = (projectId: string, _semesterId?: string) =>
  officialProjectRosters[projectId] ?? []

// ── Database values ↔ the labels the pages show ──────────────────────────────
const TERMS = {
  SPRING: { code: 'SP', label: 'Spring', order: 1 },
  SUMMER: { code: 'SU', label: 'Summer', order: 2 },
  FALL: { code: 'FA', label: 'Fall', order: 3 },
} as const
const STATUS_LABELS: Record<ProjectRead['status'], ProjectStatusLabel> = {
  NEW: 'New',
  RETURNING: 'In Progress',
  HOLD: 'Paused',
  COMPLETE: 'Completed',
  WITHDRAWN: 'Dropped',
}
const YEAR_LABELS: Record<EnrollmentRead['year'], string> = {
  FRESHMAN: '1st Year',
  SOPHOMORE: '2nd Year',
  JUNIOR: '3rd Year',
  SENIOR: '4th Year',
  UNKNOWN: 'Unknown',
}
const GENDER_LABELS: Record<EnrollmentRead['gender'], string> = {
  FEMALE: 'F',
  MALE: 'M',
  OTHER: 'Other',
  UNKNOWN: 'Unknown',
}
const COURSE_LABELS: Record<Exclude<EnrollmentRead['class'], 'UNKNOWN'>, Course> = {
  EPCS_2200: 'EPCS 2200',
  EPCS_3200: 'EPCS 3200',
}
const DAY_LABELS: Record<EnrollmentRead['meetingDay'], string> = {
  WEDNESDAY: 'Wednesday',
  THURSDAY: 'Thursday',
  UNKNOWN: '',
}
const TYPE_LABELS: Record<ProjectRead['type'], string> = {
  SOFTWARE: 'Software',
  HARDWARE: 'Hardware',
  BOTH: 'Software & Hardware',
  UNKNOWN: '',
}
function valueFor<K extends string>(labels: Record<K, string>, label: string | undefined | null) {
  if (!label) return undefined
  return (Object.keys(labels) as K[]).find((key) => labels[key] === label)
}
export const statusValue = (label: string) => valueFor(STATUS_LABELS, label)
export const yearValue = (label: string) => valueFor(YEAR_LABELS, label)
export const genderValue = (label: string) => valueFor(GENDER_LABELS, label)
export const courseValue = (label?: string | null) => valueFor(COURSE_LABELS, label)
export const meetingDayValue = (label?: string) => valueFor(DAY_LABELS, label)
export const typeValue = (label?: string) => valueFor(TYPE_LABELS, label)
const courseLabel = (value: EnrollmentRead['class']) =>
  value === 'UNKNOWN' ? undefined : COURSE_LABELS[value]

function splitList(text: string) {
  return text
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

function fill<T>(list: T[], items: T[]) {
  list.splice(0, list.length, ...items)
}

let loading: Promise<void> | null = null
/** Reads every record from the database. Calls made while a load is running share it. */
export function loadDatabase() {
  loading ??= readDatabase().finally(() => {
    loading = null
  })
  return loading
}

async function readDatabase() {
  const [semesterRows, partnerRows, projectRows, studentRows] = await Promise.all([
    $fetch<SemesterRead[]>('/api/semesters'),
    $fetch<PartnerRead[]>('/api/partners'),
    $fetch<ProjectRead[]>('/api/projects'),
    $fetch<StudentRead[]>('/api/students'),
  ])

  const semesterOrder = (s: SemesterRead) => s.year * 10 + TERMS[s.season].order
  const sortedSemesters = [...semesterRows].sort((a, b) => semesterOrder(a) - semesterOrder(b))
  const codeOf = new Map(
    sortedSemesters.map((s) => [s.id, `${TERMS[s.season].code}${String(s.year).slice(-2)}`])
  )
  const rankOf = new Map(sortedSemesters.map((s, index) => [s.id, index]))
  const bySemester = (a: { semesterId: string }, b: { semesterId: string }) =>
    (rankOf.get(a.semesterId) ?? 0) - (rankOf.get(b.semesterId) ?? 0)
  const code = (semesterId: string) => codeOf.get(semesterId) ?? semesterId

  fill(
    semesters,
    sortedSemesters.map((s) => ({
      id: code(s.id),
      recordId: s.id,
      label: `${TERMS[s.season].label} ${s.year}`,
      year: s.year,
      term: TERMS[s.season].label,
    }))
  )

  const partnerContact = new Map(
    partnerRows.map((p) => [p.id, p.Contacts.find((c) => c.isPrimary) ?? p.Contacts[0]])
  )
  fill(
    partners,
    partnerRows.map((p) => {
      const contact = partnerContact.get(p.id)
      return {
        id: p.id,
        name: p.name,
        contact: contact?.name ?? '',
        email: contact?.email ?? '',
        phone: contact?.phone ?? '',
        activeProjects: projectRows.filter(
          (project) =>
            project.partnerId === p.id &&
            (project.status === 'NEW' || project.status === 'RETURNING')
        ).length,
      }
    })
  )

  const mentorsOf = (team: ProjectRead['Teams'][number]) =>
    team.Memberships.filter((m) => m.isMentor).map(
      (m) => `${m.Student.firstName} ${m.Student.lastName}`
    )

  fill(
    projects,
    projectRows.map((p) => {
      const contact = partnerContact.get(p.partnerId)
      const projectTeams = [...p.Teams].sort(bySemester)
      return {
        id: p.id,
        name: p.name,
        partnerId: p.partnerId,
        type: TYPE_LABELS[p.type],
        status: STATUS_LABELS[p.status],
        description: p.description,
        skills: splitList(p.skills),
        semesters: projectTeams.map((team) => code(team.semesterId)),
        mentorName: projectTeams.length ? mentorsOf(projectTeams.at(-1)!).join(', ') : '',
        mentorEmail: '',
        semesterDetails: projectTeams.map((team) => ({
          semesterId: code(team.semesterId),
          contactName: contact?.name ?? '',
          contactEmail: contact?.email ?? '',
          contactPhone: contact?.phone ?? '',
          mentorName: mentorsOf(team).join(', '),
          mentorEmail: '',
          teamSkills: splitList(p.skills),
        })),
      }
    })
  )

  fill(
    teams,
    projectRows.flatMap((p) =>
      p.Teams.map((team) => {
        const members = team.Memberships.filter((m) => !m.isMentor)
        return {
          recordId: team.id,
          projectId: p.id,
          semesterId: code(team.semesterId),
          studentIds: members.map((m) => m.studentId),
          mentorNames: mentorsOf(team),
          meetingDay: DAY_LABELS[team.meetingDay],
          membershipIds: Object.fromEntries(members.map((m) => [m.studentId, m.id])),
        }
      })
    )
  )

  const placed = new Set(teams.flatMap((t) => t.studentIds.map((id) => `${id}:${t.semesterId}`)))
  fill(
    students,
    studentRows.map((s) => {
      const enrollments = [...s.Enrollments].sort(bySemester)
      const detailFor = (e: EnrollmentRead): StudentEnrollment => ({
        gender: GENDER_LABELS[e.gender],
        major: e.major,
        year: YEAR_LABELS[e.year],
        class: YEAR_LABELS[e.year],
        skills: e.skills ?? [],
        meetingDay: DAY_LABELS[e.meetingDay],
        courseEnrollment: courseLabel(e.class) ?? null,
        participationStatus: placed.has(`${s.id}:${code(e.semesterId)}`)
          ? 'Assigned'
          : 'Unassigned',
        enrollmentId: e.id,
      })
      const latest = enrollments.at(-1)
      const latestDetail: StudentEnrollment = latest
        ? detailFor(latest)
        : { gender: '', major: '', year: '', class: '', skills: [], meetingDay: '' }
      return {
        id: s.id,
        name: `${s.firstName} ${s.lastName}`,
        firstName: s.firstName,
        lastName: s.lastName,
        netID: s.netID,
        email: s.email ?? '',
        raceEthnicity: '',
        ...latestDetail,
        enrollmentSemester: latest && code(latest.semesterId),
        semesters: enrollments.map((e) => code(e.semesterId)),
        courseBySemester: Object.fromEntries(
          enrollments.flatMap((e) => {
            const course = courseLabel(e.class)
            return course ? [[code(e.semesterId), course]] : []
          })
        ),
        enrollmentDetails: Object.fromEntries(
          enrollments.map((e) => [code(e.semesterId), detailFor(e)])
        ),
        projects: s.Memberships.filter((m) => !m.isMentor).map((m) => m.Team.projectId),
        isMentor: s.isMentor,
      }
    })
  )

  fill(
    choices,
    studentRows.flatMap((s) =>
      s.Choices.map((c) => ({
        studentId: s.id,
        projectId: c.projectId,
        semesterId: code(c.semesterId),
        rank: c.rank,
      }))
    )
  )

  const enrolled = new Set(students.flatMap((s) => s.semesters))
  latestSemesterId.value =
    [...semesters].reverse().find((s) => enrolled.has(s.id))?.id ?? semesters.at(-1)?.id ?? 'all'
  databaseVersion.value++
}

export const getPartnerById = (id: string) => partners.find((p) => p.id === id)
export const getProjectById = (id: string) => projects.find((p) => p.id === id)
export const getStudentById = (id: string) => students.find((s) => s.id === id)
export const getSemesterLabel = (id: string) => semesters.find((s) => s.id === id)?.label ?? id
export const getClassStanding = (year: string) =>
  ({
    '1st Year': 'Freshman',
    '2nd Year': 'Sophomore',
    '3rd Year': 'Junior',
    '4th Year': 'Senior',
  })[year] ??
  (year || 'Not enrolled')
export const getStudentCourse = (student: Student) => student.courseEnrollment ?? 'Unknown'
/** Mentors on a project's team that semester, or '' when none are recorded. */
export const getMentorNames = (projectId: string, semesterId: string) =>
  teams
    .find((team) => team.projectId === projectId && team.semesterId === semesterId)
    ?.mentorNames.join(', ') ?? ''

/** The student with the class details from the latest selected semester they were enrolled in. */
export function getStudentForSemester(student: Student, selection: string | string[]): Student {
  if (selection === 'all') return student
  const selected = typeof selection === 'string' ? [selection] : selection
  const semester = semesters
    .filter((item) => selected.includes(item.id) && student.semesters.includes(item.id))
    .at(-1)
  const details = semester && student.enrollmentDetails?.[semester.id]
  return details ? { ...student, ...details } : student
}

/**
 * The records AI Mode answers from: the same database records these pages show (loaded by
 * loadDatabase()). Without them the server falls back to verified-data.json, which is empty on a
 * fresh checkout, so AI Mode would answer "0 students" while the tabs list hundreds.
 */
export function getEditedReportWorkspace() {
  return { semesters, students, projects, partners, teams, choices }
}
