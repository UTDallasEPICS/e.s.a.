/**
 * Purpose
 * Check that no person's name or contact detail reaches the AI planner, and that answers still work.
 *
 * Inputs
 * - The made-up test records in tests/support/records.json.
 *
 * Outputs
 * - Passing assertions, or a failure naming what leaked.
 *
 * Pseudocode
 * Build the mask from test records → send a question that mentions people through the real planner
 * path → check the outgoing text has none of them → check the reply gets the real names back.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import records from '../../../tests/support/records.json'
import { plannerNameMask, maskMessages } from './plannerPrivacy'
import { runAcademicQuestion } from './academicReport'
import { withReportData } from './academicReportData'

const data: any = { ...records, _database: { students: [], contacts: [] }, _seedStudents: [] }
const student = data.students[0]
const partner = data.partners[0]
const project = data.projects.find((p: any) => p.mentorName)

function personalStrings(): string[] {
  const values: string[] = []
  for (const s of data.students) values.push(s.name, s.email, s.netID)
  for (const p of data.partners) values.push(p.contact, p.email, p.phone)
  for (const p of data.projects) values.push(p.mentorName, p.mentorEmail)
  return values.filter((v) => typeof v === 'string' && v.length >= 5)
}

test('mask swaps names, emails, NetIDs and phones and unmask restores them', () => {
  const names = plannerNameMask(data)
  const text = `Is ${student.name} (${student.email}, ${student.netID}) on a team? Call ${partner.contact} at ${partner.phone}. Ask ${project.mentorName}.`
  const masked = names.mask(text)
  for (const value of [student.name, student.email, student.netID, partner.contact, partner.phone, project.mentorName]) {
    assert.ok(!masked.toLowerCase().includes(value.toLowerCase()), `${value} leaked: ${masked}`)
  }
  assert.match(masked, /PERSON_\d{4}/)
  assert.equal(names.unmask(names.mask(student.name)), student.name)
})

test('names and emails right after a JSON escape like \\n or \\t are still hidden', () => {
  const names = plannerNameMask(data)
  const masked = names.mask(JSON.stringify({ question: `list\n${student.name}\t${student.email}` }))
  for (const value of [student.name, student.email]) {
    assert.ok(!masked.toLowerCase().includes(value.toLowerCase()), `${value} leaked: ${masked}`)
  }
  assert.ok(masked.includes('list\\n'), masked)
})

test('names are matched regardless of case, spacing and last-name-first order', () => {
  const names = plannerNameMask(data)
  const reversed = `${student.lastName}, ${student.firstName}`
  for (const form of [student.name.toUpperCase(), student.name.replace(' ', '   '), reversed]) {
    assert.doesNotMatch(names.mask(`find ${form} please`), new RegExp(student.lastName, 'i'), form)
  }
})

test('organization names and ordinary words are left alone', () => {
  const names = plannerNameMask(data)
  const question = `Who was the partner for ${project.name}? Show ${partner.name}. Count students by major.`
  assert.equal(names.mask(question), question)
})

test('the planner never sees people from the question or the previous result', async () => {
  const names = plannerNameMask(data)
  const sent: string[] = []
  await withReportData(data, () =>
    runAcademicQuestion(`What project is ${student.name} on, and who mentors it?`, undefined, {
      authorized: true,
      previousQuestion: `Show ${data.students[1].name}`,
      resultContext: {
        question: `Show ${data.students[1].name}`,
        result: {
          columns: [{ key: 'studentName' }],
          rows: data.students.slice(0, 20).map((s: any) => ({ values: { studentName: s.name } })),
        },
      },
      requestPlan: async (messages) => {
        sent.push(JSON.stringify(maskMessages(messages, names.mask)))
        return names.unmask('{"clarification":"Which semester for PERSON_0001?"}')
      },
    })
  )
  assert.ok(sent.length > 0, 'expected the planner to be asked')
  const outgoing = sent.join('\n').toLowerCase()
  for (const value of personalStrings()) {
    assert.ok(!outgoing.includes(value.toLowerCase()), `${value} would have been sent to OpenRouter`)
  }
})

test('placeholders in the reply become real names again, safely escaped for JSON', () => {
  const tricky = { students: [{ name: 'Zoë "Z" O\'Neil', email: 'z@example.com' }] }
  const names = plannerNameMask(tricky)
  const token = names.mask(tricky.students[0]!.name)
  const reply = JSON.parse(names.unmask(JSON.stringify({ filter: { value: token } })))
  assert.equal(reply.filter.value, tricky.students[0]!.name)
})

test('a hidden NetID or email comes back as that NetID or email, not the person\'s name', () => {
  const names = plannerNameMask(data)
  for (const value of [student.netID, student.email]) {
    const token = names.mask(value)
    assert.match(token, /^PERSON_\d{4}$/)
    assert.equal(names.unmask(token), value)
  }
  // Every spelling of the name still comes back as the name itself.
  assert.equal(names.unmask(names.mask(`${student.lastName}, ${student.firstName}`)), student.name)
})

test('GitHub and Discord usernames are hidden too', () => {
  const withHandles = {
    students: [{ name: 'Jordan Example', github: 'https://github.com/jexample/', discord: '@jordan_e' }],
  }
  const names = plannerNameMask(withHandles)
  const masked = names.mask('which project is github user jexample or discord jordan_e on?')
  assert.doesNotMatch(masked, /jexample|jordan_e/)
  assert.match(names.unmask(masked), /jexample.*jordan_e/)
})

test('students hidden in Recovery (only in the database) are hidden from the planner too', () => {
  const names = plannerNameMask({
    students: [],
    _database: { students: [{ firstName: 'Jordan', lastName: 'Hiddenperson', email: 'jh@example.com' }] },
  })
  assert.doesNotMatch(names.mask('what team was Jordan Hiddenperson on?'), /Hiddenperson/)
})
