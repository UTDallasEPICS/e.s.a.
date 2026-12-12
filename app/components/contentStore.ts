import { ref } from 'vue'
import { recoveryListProblem } from '#shared/recoveryList'
import {
  courseValue,
  genderValue,
  getSemesterLabel,
  loadDatabase,
  meetingDayValue,
  partners,
  projects,
  semesters,
  statusValue,
  students,
  teams,
  typeValue,
  yearValue,
} from './data'
import type { Course, Project, ProjectStatusLabel, Student } from './data'

// Saves from the Database page. Edits go to the real database, then the records are read
// again. A few things the redesign lets people type have nowhere to live in the database
// yet (race and ethnicity, status notes, project numbers, per-semester contacts and
// mentors); those are kept on screen until the next reload and a notice says so.
//
// "Remove" hides a student or project for everyone on this page and lists it under Settings →
// Recovery (saved on the server, see server/utils/recoveryList.ts), so nothing is lost by a
// mis-click. It stays in the database, so Team Formation still sees it until it's permanently
// deleted. "Permanently delete" there removes it from
// the database (with its enrollments, choices and team places).

// ── Notices ─────────────────────────────────────────────────────────────────
function notify(title: string, description?: string, color: 'success' | 'error' | 'warning' = 'success') {
  try {
    useToast().add({ title, description, color })
  } catch {
    if (color === 'error') console.error(title, description)
  }
}

function problem(error: unknown) {
  const e = error as { data?: { statusMessage?: string; message?: string }; message?: string }
  return e?.data?.statusMessage ?? e?.data?.message ?? e?.message ?? 'Something went wrong.'
}

/** Runs the saves, then reads the database again whether or not they worked. */
async function save(what: string, run: () => Promise<unknown>, notSaved: string[] = []) {
  try {
    await run()
    notify(
      `Saved ${what}`,
      notSaved.length ? `${notSaved.join(', ')} can't be stored in the database yet.` : undefined,
      notSaved.length ? 'warning' : 'success'
    )
    return true
  } catch (error) {
    notify(`Could not save ${what}`, problem(error), 'error')
    return false
  } finally {
    await loadDatabase()
    applyHidden()
  }
}

const recordId = (semesterCode: string) =>
  semesters.find((s) => s.id === semesterCode)?.recordId ?? semesterCode

// ── Recovery (saved on the server, shared by everyone signed in) ──────────────────────────────────────────────────
export type RecoveryItem =
  | {
      key: string
      type: 'student'
      deletedAt: string
      record: Student
      assignments?: { projectId: string; semesterId: string }[]
    }
  | { key: string; type: 'project'; deletedAt: string; record: Project }

export type ProjectAssignmentRemoval = {
  id: string
  projectId: string
  projectName: string
  semesterId: string
  studentName: string
  note: string
  removedAt: string
}

export const recoveryItems = ref<RecoveryItem[]>([])
export const projectAssignmentRemovals = ref<ProjectAssignmentRemoval[]>([])
/** Shown on the Database page when Recovery couldn't be loaded or saved. */
export const recoveryError = ref('')

// The save time of the list this browser last read or wrote, sent with every save so the server
// can refuse a save made from an out-of-date copy (409) instead of losing someone's change.
let recoverySavedAt: string | null = null
// No saves until the list has been read, so an empty list can never overwrite a real one.
let recoveryLoaded = false
let saveChain: Promise<unknown> = Promise.resolve()

// Before Recovery was saved on the server it lived in each browser under these keys.
const LEGACY_KEYS = { items: 'esa-db:recovery-items', removals: 'esa-db:assignment-removals' }
function readLegacy(key: string): Record<string, unknown>[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}

/** Reads the Recovery list from the server, and moves this browser's old list there once. */
export async function loadRecovery() {
  recoveryLoaded = false
  // Wait for any save still in flight, so this read can't return the list from before it.
  const read = saveChain.then(() =>
    $fetch<{ items: unknown[]; removals: unknown[]; savedAt: string | null }>(
      '/api/database/recovery'
    )
  )
  saveChain = read.catch(() => undefined)
  const saved = await read
  recoverySavedAt = saved.savedAt
  recoveryItems.value = saved.items as RecoveryItem[]
  projectAssignmentRemovals.value = saved.removals as ProjectAssignmentRemoval[]
  recoveryLoaded = true
  recoveryError.value = ''

  const oldItems = readLegacy(LEGACY_KEYS.items)
  const oldRemovals = readLegacy(LEGACY_KEYS.removals)
  if (!oldItems.length && !oldRemovals.length) return
  if (recoveryListProblem({ items: oldItems, removals: oldRemovals })) return
  // Merge rather than replace, so nobody's list is lost when two browsers both had one.
  const itemKeys = new Set(recoveryItems.value.map((item) => item.key))
  const removalIds = new Set(projectAssignmentRemovals.value.map((change) => change.id))
  recoveryItems.value.push(...(oldItems.filter((i) => !itemKeys.has(i.key as string)) as RecoveryItem[]))
  projectAssignmentRemovals.value.push(
    ...(oldRemovals.filter((r) => !removalIds.has(r.id as string)) as ProjectAssignmentRemoval[])
  )
  if (await persistRecovery()) {
    localStorage.removeItem(LEGACY_KEYS.items)
    localStorage.removeItem(LEGACY_KEYS.removals)
  }
}

/** Saves the whole Recovery list on the server. Saves run one at a time, in order. */
function persistRecovery(): Promise<boolean> {
  if (!recoveryLoaded) {
    recoveryError.value =
      "Recovery couldn't be loaded, so changes to it can't be saved. Reload the page."
    return Promise.resolve(false)
  }
  const run = saveChain.then(async () => {
    // Copy the list when this save runs, not when it was queued, so a change that an earlier
    // failed save rolled back is never sent.
    const list = JSON.parse(
      JSON.stringify({ items: recoveryItems.value, removals: projectAssignmentRemovals.value })
    )
    try {
      const result = await $fetch<{ savedAt: string }>('/api/database/recovery', {
        method: 'PUT',
        body: { list, baseSavedAt: recoverySavedAt },
      })
      recoverySavedAt = result.savedAt
      recoveryError.value = ''
      return true
    } catch (error) {
      const status = (error as { statusCode?: number })?.statusCode
      if (status === 409) {
        // Someone else changed Recovery since this page read it. Stop saving from this copy.
        recoveryLoaded = false
        recoveryError.value =
          'Someone else changed Recovery at the same time, so your last change was not saved. Reload the page and try again.'
      } else {
        recoveryError.value = `Recovery could not be saved: ${problem(error)}`
      }
      return false
    }
  })
  saveChain = run
  return run
}

/** Takes hidden records out of the loaded lists. Called after every load. */
export function applyHidden() {
  for (const item of recoveryItems.value) {
    const list: { id: string }[] = item.type === 'student' ? students : projects
    const index = list.findIndex((record) => record.id === item.record.id)
    if (index >= 0) list.splice(index, 1)
    if (item.type === 'student') {
      teams.forEach((team) => {
        team.studentIds = team.studentIds.filter((id) => id !== item.record.id)
      })
    }
  }
}

export async function removeStudent(studentId: string) {
  const record = students.find((s) => s.id === studentId)
  if (!record) return
  recoveryItems.value.unshift({
    key: `student:${studentId}`,
    type: 'student',
    deletedAt: new Date().toISOString(),
    record: { ...record },
    assignments: teams
      .filter((team) => team.studentIds.includes(studentId))
      .map((team) => ({ projectId: team.projectId, semesterId: team.semesterId })),
  })
  applyHidden()
  if (!(await persistRecovery())) {
    recoveryItems.value = recoveryItems.value.filter((item) => item.record.id !== record.id)
    await loadDatabase()
    applyHidden()
    notify(`Could not remove ${record.name}`, recoveryError.value, 'error')
    return
  }
  notify(`${record.name} moved to Recovery`, 'Restore or permanently delete it under Settings.')
}

export async function removeProject(projectId: string) {
  const record = projects.find((p) => p.id === projectId)
  if (!record) return
  recoveryItems.value.unshift({
    key: `project:${projectId}`,
    type: 'project',
    deletedAt: new Date().toISOString(),
    record: { ...record, semesters: [...record.semesters] },
  })
  applyHidden()
  if (!(await persistRecovery())) {
    recoveryItems.value = recoveryItems.value.filter((item) => item.record.id !== record.id)
    await loadDatabase()
    applyHidden()
    notify(`Could not remove ${record.name}`, recoveryError.value, 'error')
    return
  }
  notify(`${record.name} moved to Recovery`, 'Restore or permanently delete it under Settings.')
}

export async function restoreItem(key: string) {
  const index = recoveryItems.value.findIndex((item) => item.key === key)
  if (index < 0) return
  const [item] = recoveryItems.value.splice(index, 1)
  if (!(await persistRecovery())) {
    if (item) recoveryItems.value.splice(index, 0, item)
    notify(`Could not restore ${item?.record.name ?? 'it'}`, recoveryError.value, 'error')
    return
  }
  await loadDatabase()
  applyHidden()
  if (item) notify(`Restored ${item.record.name}`)
}

export async function permanentlyDeleteItem(key: string) {
  const item = recoveryItems.value.find((entry) => entry.key === key)
  if (!item) return
  const url = item.type === 'student' ? `/api/students/${item.record.id}` : `/api/projects/${item.record.id}`
  try {
    await $fetch(url, { method: 'DELETE' })
  } catch (error) {
    // Already gone (someone else deleted it): just take it off the list.
    if ((error as { statusCode?: number })?.statusCode !== 404) {
      notify(`Could not delete ${item.record.name}`, problem(error), 'error')
      await loadDatabase()
      applyHidden()
      return
    }
  }
  recoveryItems.value = recoveryItems.value.filter((entry) => entry.key !== key)
  if (await persistRecovery()) notify(`Deleted ${item.record.name}`)
  else
    notify(
      `Deleted ${item.record.name}, but Recovery wasn't updated`,
      `${recoveryError.value} It may still be listed; Delete Forever will clear it.`,
      'warning'
    )
  await loadDatabase()
  applyHidden()
}

// ── Students ────────────────────────────────────────────────────────────────
function splitName(name: string) {
  const parts = name.trim().split(/\s+/)
  return parts.length > 1
    ? { firstName: parts.slice(0, -1).join(' '), lastName: parts.at(-1)! }
    : { firstName: parts[0] ?? '', lastName: '' }
}

/** A UT Dallas address is netID@utdallas.edu, so the netID can come from it. */
function netIdFromEmail(email: string) {
  const [user, domain] = email.trim().toLowerCase().split('@')
  return domain === 'utdallas.edu' && user ? user : null
}

export async function addStudent(student: Partial<Student> & { name: string; email: string }) {
  const semester = semesters.at(-1)
  const { firstName, lastName } = splitName(student.name)
  const enrollment = semester && {
    semesterId: semester.recordId,
    major: student.major ?? '',
    year: yearValue(student.year ?? '') ?? 'UNKNOWN',
    gender: genderValue(student.gender ?? '') ?? 'UNKNOWN',
    class: courseValue(student.courseEnrollment) ?? 'UNKNOWN',
    meetingDay: meetingDayValue(student.meetingDay) ?? 'UNKNOWN',
    skills: student.skills ?? [],
  }
  return save(
    student.name,
    () =>
      $fetch('/api/students', {
        method: 'POST',
        body: {
          firstName,
          lastName,
          email: student.email || null,
          netID: student.netID ?? netIdFromEmail(student.email),
          Enrollments: enrollment ? [enrollment] : [],
        },
      }),
    student.raceEthnicity && student.raceEthnicity !== 'Not provided' ? ['Race and ethnicity'] : []
  )
}

/** Saves a partner's email on its primary contact, or adds a contact when it has none. */
export async function updatePartnerEmail(partnerId: string, email: string) {
  const partner = partners.find((p) => p.id === partnerId)
  if (!partner) return false
  const value = email.trim()
  return save(`${partner.name}'s email`, async () => {
    const row = await $fetch<{ Contacts: { id: string; isPrimary: boolean }[] }>(
      `/api/partners/${partnerId}`
    )
    const contact = row.Contacts.find((c) => c.isPrimary) ?? row.Contacts[0]
    if (contact) {
      await $fetch(`/api/contacts/${contact.id}`, { method: 'PUT', body: { email: value } })
    } else {
      await $fetch('/api/contacts', {
        method: 'POST',
        body: { partnerId, name: partner.contact || partner.name, email: value, isPrimary: true },
      })
    }
  })
}

const ENROLLMENT_FIELDS = ['gender', 'major', 'year', 'class', 'courseEnrollment', 'meetingDay', 'skills'] as const

export async function updateStudent(
  studentId: string,
  updates: Partial<Student>,
  semesterId?: string
) {
  const student = students.find((s) => s.id === studentId)
  if (!student) return
  const target = semesterId ?? student.semesters.at(-1)
  const enrollmentId = target ? student.enrollmentDetails?.[target]?.enrollmentId : undefined
  const notSaved: string[] = []
  if ('raceEthnicity' in updates && updates.raceEthnicity !== student.raceEthnicity)
    notSaved.push('Race and ethnicity')
  if ('statusNote' in updates) notSaved.push('Status notes')
  if ('participationStatus' in updates && updates.participationStatus === 'Exited Program')
    notSaved.push('Exited Program status')

  // Show the change right away; the reload after saving replaces it with what was stored.
  Object.assign(student, updates)

  const studentBody: Record<string, unknown> = {}
  if (updates.name !== undefined) Object.assign(studentBody, splitName(updates.name))
  if (updates.firstName !== undefined) studentBody.firstName = updates.firstName
  if (updates.lastName !== undefined) studentBody.lastName = updates.lastName
  if (updates.email !== undefined) studentBody.email = updates.email || null
  if (updates.isMentor !== undefined) studentBody.isMentor = updates.isMentor

  const enrollmentBody: Record<string, unknown> = {}
  if (updates.major !== undefined) enrollmentBody.major = updates.major
  if (updates.year !== undefined) enrollmentBody.year = yearValue(updates.year)
  if (updates.gender !== undefined) enrollmentBody.gender = genderValue(updates.gender)
  if (updates.courseEnrollment !== undefined) enrollmentBody.class = courseValue(updates.courseEnrollment)
  if (updates.meetingDay !== undefined) enrollmentBody.meetingDay = meetingDayValue(updates.meetingDay)
  if (updates.skills !== undefined) enrollmentBody.skills = updates.skills
  Object.keys(enrollmentBody).forEach((key) => enrollmentBody[key] === undefined && delete enrollmentBody[key])
  const wantsEnrollment = ENROLLMENT_FIELDS.some((key) => key in updates)
  if (wantsEnrollment && !enrollmentId) notSaved.push(`Class details (not enrolled in ${target ? getSemesterLabel(target) : 'a semester'})`)

  if (!Object.keys(studentBody).length && !(enrollmentId && Object.keys(enrollmentBody).length)) {
    if (notSaved.length) notify(`${student.name}: nothing saved`, `${notSaved.join(', ')} can't be stored in the database yet.`, 'warning')
    return true
  }
  return save(
    student.name,
    async () => {
      if (Object.keys(studentBody).length)
        await $fetch(`/api/students/${studentId}`, { method: 'PUT', body: studentBody })
      if (enrollmentId && Object.keys(enrollmentBody).length)
        await $fetch(`/api/enrollments/${enrollmentId}`, { method: 'PUT', body: enrollmentBody })
    },
    notSaved
  )
}

// The Database page's student edit form (workbench version), kept for its callers.
export type StudentEdit = {
  firstName: string
  lastName: string
  email: string
  major: string
  year: string
  gender: string
  course?: Course
}
export function saveStudent(student: Student, edit: StudentEdit) {
  return updateStudent(student.id, {
    firstName: edit.firstName,
    lastName: edit.lastName,
    email: edit.email,
    major: edit.major,
    year: edit.year,
    gender: edit.gender,
    courseEnrollment: edit.course,
  })
}

// ── Projects ────────────────────────────────────────────────────────────────
export async function addProject(project: Partial<Project> & { name: string; partnerId: string }) {
  const previous = (code: string) =>
    teams.filter((t) => t.semesterId === code).at(0)?.meetingDay
  const notSaved: string[] = []
  if (project.projectNumber !== undefined) notSaved.push('Project number')
  if (project.mentorName || project.mentorEmail) notSaved.push('Mentor')
  return save(
    project.name,
    () =>
      $fetch('/api/projects', {
        method: 'POST',
        body: {
          name: project.name,
          description: project.description ?? '',
          type: typeValue(project.type) ?? 'UNKNOWN',
          status: statusValue(project.status ?? 'New') ?? 'NEW',
          repoURL: '',
          skills: (project.skills ?? []).join(', '),
          partnerId: project.partnerId,
          Teams: (project.semesters ?? []).filter(Boolean).map((code) => ({
            semesterId: recordId(code),
            meetingDay: meetingDayValue(previous(code)) ?? 'UNKNOWN',
          })),
        },
      }),
    notSaved
  )
}

export async function updateProject(projectId: string, updates: Partial<Project>) {
  const project = projects.find((p) => p.id === projectId)
  if (!project) return
  const before = { ...project, semesters: [...project.semesters], skills: [...project.skills] }
  Object.assign(project, updates)

  const body: Record<string, unknown> = {}
  if (updates.name !== undefined) body.name = updates.name
  if (updates.partnerId !== undefined) body.partnerId = updates.partnerId
  if (updates.description !== undefined) body.description = updates.description
  if (updates.status !== undefined && updates.status !== 'Active') body.status = statusValue(updates.status)
  if (updates.type !== undefined && typeValue(updates.type)) body.type = typeValue(updates.type)
  if (updates.skills !== undefined) body.skills = updates.skills.join(', ')

  const notSaved = new Set<string>()
  if (updates.projectNumber !== undefined && updates.projectNumber !== before.projectNumber)
    notSaved.add('Project number')
  // The database keeps one skill list per project (team formation reads it), so a
  // semester's team skills become the project's skills.
  for (const detail of updates.semesterDetails ?? []) {
    const old = before.semesterDetails?.find((d) => d.semesterId === detail.semesterId)
    if (detail.teamSkills && detail.teamSkills.join(',') !== (old?.teamSkills ?? before.skills).join(','))
      body.skills = detail.teamSkills.join(', ')
    if ((detail.statusNote ?? '') !== (old?.statusNote ?? '')) notSaved.add('Status notes')
    if (detail.status && detail.status !== (old?.status ?? detail.status)) notSaved.add('Per-semester status')
    if ((detail.contactName ?? '') !== (old?.contactName ?? '') || (detail.contactEmail ?? '') !== (old?.contactEmail ?? '') || (detail.contactPhone ?? '') !== (old?.contactPhone ?? ''))
      notSaved.add('Per-semester contacts (edit them on the partner)')
    if ((detail.mentorName ?? '') !== (old?.mentorName ?? '') || (detail.mentorEmail ?? '') !== (old?.mentorEmail ?? ''))
      notSaved.add('Mentors (add them to the team in All records)')
  }

  // New semesters become teams; taking a semester away is done in All records, where the
  // team's members can be seen first.
  const added = (updates.semesters ?? []).filter((code) => !before.semesters.includes(code))
  const kept = updates.semesters
  const dropped = kept ? before.semesters.filter((code) => !kept.includes(code)) : []
  if (dropped.length) notSaved.add('Removing semesters (use All records)')
  const lastDay = teams.filter((t) => t.projectId === projectId).at(-1)?.meetingDay

  if (!Object.keys(body).length && !added.length) {
    if (notSaved.size)
      notify(`${project.name}: nothing saved`, `${[...notSaved].join(', ')} can't be stored in the database yet.`, 'warning')
    return true
  }
  return save(
    project.name,
    async () => {
      if (Object.keys(body).length) await $fetch(`/api/projects/${projectId}`, { method: 'PUT', body })
      for (const code of added)
        await $fetch('/api/teams', {
          method: 'POST',
          body: { projectId, semesterId: recordId(code), meetingDay: meetingDayValue(lastDay) ?? 'UNKNOWN' },
        })
    },
    [...notSaved]
  )
}

export type ProjectEdit = {
  name: string
  partnerId: string
  status: ProjectStatusLabel
  description: string
}
export function saveProject(projectId: string, edit: ProjectEdit) {
  return updateProject(projectId, edit)
}
export function saveProjectSkills(projectId: string, skills: string[]) {
  return updateProject(projectId, { skills })
}

/** Takes students off a project's team for a semester (their membership rows are deleted). */
export async function removeProjectAssignments(
  projectId: string,
  semesterId: string,
  assignmentKeys: string[],
  note: string
) {
  const project = projects.find((p) => p.id === projectId)
  const team = teams.find((t) => t.projectId === projectId && t.semesterId === semesterId)
  if (!project || !team) return
  const studentIds = assignmentKeys
    .filter((key) => key.startsWith('student:'))
    .map((key) => key.slice('student:'.length))
  const removedAt = new Date().toISOString()
  const ok = await save(`${project.name} team`, async () => {
    for (const studentId of studentIds) {
      const membershipId = team.membershipIds[studentId]
      if (membershipId) await $fetch(`/api/memberships/${membershipId}`, { method: 'DELETE' })
    }
  })
  if (!ok) return
  studentIds.forEach((studentId, index) => {
    projectAssignmentRemovals.value.unshift({
      id: `${projectId}:${semesterId}:${Date.now()}:${index}`,
      projectId,
      projectName: project.name,
      semesterId,
      studentName: students.find((s) => s.id === studentId)?.name ?? studentId,
      note,
      removedAt,
    })
  })
  if (!(await persistRecovery()))
    notify('The removal note was not saved', recoveryError.value, 'warning')
}
