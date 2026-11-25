import { courseValue, genderValue, loadDatabase, statusValue, yearValue } from './data'
import type { Course, ProjectStatusLabel, Student } from './data'

// Saves from the Database page's own edit forms. Everything else (adding, removing,
// contacts, choices, enrollments, teams) is done in the All records tab.

export type StudentEdit = {
  firstName: string
  lastName: string
  email: string
  major: string
  year: string
  gender: string
  course?: Course
}

export async function saveStudent(student: Student, edit: StudentEdit) {
  try {
    await $fetch(`/api/students/${student.id}`, {
      method: 'PUT',
      body: {
        firstName: edit.firstName,
        lastName: edit.lastName,
        email: edit.email || null,
      },
    })
    if (student.enrollmentId) {
      await $fetch(`/api/enrollments/${student.enrollmentId}`, {
        method: 'PUT',
        body: {
          major: edit.major,
          year: yearValue(edit.year),
          gender: genderValue(edit.gender),
          class: courseValue(edit.course),
        },
      })
    }
  } finally {
    // Also after a failure: the first of the two saves may have gone through.
    await loadDatabase()
  }
}

export type ProjectEdit = {
  name: string
  partnerId: string
  status: ProjectStatusLabel
  description: string
}

export async function saveProject(projectId: string, edit: ProjectEdit) {
  await $fetch(`/api/projects/${projectId}`, {
    method: 'PUT',
    body: { ...edit, status: statusValue(edit.status) },
  })
  await loadDatabase()
}

export async function saveProjectSkills(projectId: string, skills: string[]) {
  await $fetch(`/api/projects/${projectId}`, {
    method: 'PUT',
    body: { skills: skills.join(', ') },
  })
  await loadDatabase()
}
