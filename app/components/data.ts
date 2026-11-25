import { reactive, ref } from 'vue'
import type { EnrollmentRead } from '#server/services/enrollmentService'
import type { PartnerRead } from '#server/services/partnerService'
import type { ProjectRead } from '#server/services/projectService'
import type { SemesterRead } from '#server/services/semesterService'
import type { StudentRead } from '#server/services/studentService'

// The Database page's records, read from the real database. loadDatabase() (called in
// the browser only, never during SSR, where these arrays would be shared between
// requests) fills the arrays below in the shape the pages were designed around.
// Semesters are keyed by a short code here ("FA26"); `recordId` is the database id.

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
  activeProjects: number
}
export type ProjectStatusLabel = 'New' | 'In Progress' | 'Paused' | 'Completed' | 'Dropped'
export type Project = {
  id: string
  name: string
  partnerId: string
  status: ProjectStatusLabel
  description: string
  /** Skills the project needs. Team formation uses them to break ties. */
  skills: string[]
  /** Semesters with a team, oldest first. */
  semesters: string[]
}
export type Course = 'EPCS 2200' | 'EPCS 3200'
export type Student = {
  id: string
  name: string
  firstName: string
  lastName: string
  netID: string
  email: string
  /** The latest enrollment, which the class details below come from. */
  enrollmentId?: string
  enrollmentSemester?: string
  gender: string
  major: string
  year: string
  class: string
  skills: string[]
  /** Enrolled semesters, oldest first. */
  semesters: string[]
  courseBySemester: Record<string, Course>
  projects: string[]
  isMentor: boolean
  courseEnrollment?: Course
}
export type Team = {
  projectId: string
  semesterId: string
  studentIds: string[]
  mentorNames: string[]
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
}
const GENDER_LABELS: Record<EnrollmentRead['gender'], string> = {
  FEMALE: 'F',
  MALE: 'M',
  OTHER: 'Other',
}
const COURSE_LABELS: Record<EnrollmentRead['class'], Course> = {
  EPCS_2200: 'EPCS 2200',
  EPCS_3200: 'EPCS 3200',
}
function valueFor<K extends string>(labels: Record<K, string>, label: string | undefined) {
  return (Object.keys(labels) as K[]).find((key) => labels[key] === label)
}
export const statusValue = (label: string) => valueFor(STATUS_LABELS, label)
export const yearValue = (label: string) => valueFor(YEAR_LABELS, label)
export const genderValue = (label: string) => valueFor(GENDER_LABELS, label)
export const courseValue = (label?: string) => valueFor(COURSE_LABELS, label)

function splitList(text: string) {
  return text
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

function fill<T>(list: T[], items: T[]) {
  list.splice(0, list.length, ...items)
}

export async function loadDatabase() {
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

  fill(
    partners,
    partnerRows.map((p) => {
      const contact = p.Contacts.find((c) => c.isPrimary) ?? p.Contacts[0]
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

  fill(
    projects,
    projectRows.map((p) => ({
      id: p.id,
      name: p.name,
      partnerId: p.partnerId,
      status: STATUS_LABELS[p.status],
      description: p.description,
      skills: splitList(p.skills),
      semesters: [...p.Teams].sort(bySemester).map((team) => code(team.semesterId)),
    }))
  )

  fill(
    teams,
    projectRows.flatMap((p) =>
      p.Teams.map((team) => ({
        projectId: p.id,
        semesterId: code(team.semesterId),
        studentIds: team.Memberships.filter((m) => !m.isMentor).map((m) => m.studentId),
        mentorNames: team.Memberships.filter((m) => m.isMentor).map(
          (m) => `${m.Student.firstName} ${m.Student.lastName}`
        ),
      }))
    )
  )

  fill(
    students,
    studentRows.map((s) => {
      const enrollments = [...s.Enrollments].sort(bySemester)
      const latest = enrollments.at(-1)
      return {
        id: s.id,
        name: `${s.firstName} ${s.lastName}`,
        firstName: s.firstName,
        lastName: s.lastName,
        netID: s.netID,
        email: s.email ?? '',
        enrollmentId: latest?.id,
        enrollmentSemester: latest && code(latest.semesterId),
        gender: latest ? GENDER_LABELS[latest.gender] : '',
        major: latest?.major ?? '',
        year: latest ? YEAR_LABELS[latest.year] : '',
        class: latest ? YEAR_LABELS[latest.year] : '',
        skills: latest?.skills ?? [],
        semesters: enrollments.map((e) => code(e.semesterId)),
        courseBySemester: Object.fromEntries(
          enrollments.map((e) => [code(e.semesterId), COURSE_LABELS[e.class]])
        ),
        projects: s.Memberships.filter((m) => !m.isMentor).map((m) => m.Team.projectId),
        isMentor: s.isMentor,
        courseEnrollment: latest && COURSE_LABELS[latest.class],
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
export const getStudentCourse = (student: Student) => student.courseEnrollment ?? 'Not enrolled'
/** Mentors on a project's team that semester, or '' when none are recorded. */
export const getMentorNames = (projectId: string, semesterId: string) =>
  teams
    .find((team) => team.projectId === projectId && team.semesterId === semesterId)
    ?.mentorNames.join(', ') ?? ''
