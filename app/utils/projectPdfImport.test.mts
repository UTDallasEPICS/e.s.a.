import assert from 'node:assert/strict'
import { test } from 'node:test'
import { preparePdfRows, previewPdfUpdates } from './projectPdfImport.ts'
import { projectDescriptionsSchema } from '../../server/utils/descriptionImport.ts'

const brief = {
  name: 'Portal',
  partner: 'Partner',
  description: 'Build a portal.',
  skills: 'Python, SQL',
  pageStart: 2,
  pageEnd: 5,
  term: 'Fall 2026',
  day: 'Wednesday',
  warnings: [],
}
const projects = [
  { id: 'a', name: 'Portal', description: '', skills: '' },
  { id: 'b', name: 'Device', description: 'Existing', skills: 'CAD' },
]

test('matches unique exact titles only, leaves unknown and ambiguous titles unselected', () => {
  const rows = preparePdfRows([brief, { ...brief, name: 'Portals' }], 'Wednesday.pdf', projects)
  assert.equal(rows[0].projectId, 'a')
  assert.equal(rows[0].selected, true)
  assert.equal(rows[1].projectId, '')
  assert.equal(rows[1].selected, false)
  const ambiguous = preparePdfRows([brief], 'a.pdf', [...projects, { ...projects[0], id: 'c' }])
  assert.equal(ambiguous[0].selected, false)
  assert.equal(ambiguous[0].projectId, '')
})
test('manual mapping, editing and skipping preserve both description and skills', () => {
  const rows = preparePdfRows([{ ...brief, name: 'Unmatched' }], 'a.pdf', projects)
  rows[0].projectId = 'b'
  rows[0].selected = true
  const preview = previewPdfUpdates(rows, projects)
  assert.equal(preview.errors.length, 0)
  assert.equal(preview.replacing, 1)
  assert.match(preview.updates[0].description, /Requested skills and qualifications:\nPython, SQL/)
  assert.equal(preview.updates[0].skills, 'Python, SQL')
  assert.equal(projectDescriptionsSchema.safeParse({ projects: preview.updates }).success, true)
  rows[0].selected = false
  assert.deepEqual(previewPdfUpdates(rows, projects).updates, [])
})
test('blocks duplicate targets across PDFs and invalid, missing, or oversized text', () => {
  const rows = preparePdfRows([brief, brief], 'a.pdf', projects)
  assert.match(previewPdfUpdates(rows, projects).errors[0], /more than once/)
  rows.pop()
  rows[0].projectId = 'missing'
  assert.match(previewPdfUpdates(rows, projects).errors[0], /Choose a database project/)
  rows[0].projectId = 'a'
  rows[0].skills = ''
  assert.match(previewPdfUpdates(rows, projects).errors[0], /both description and requested skills/)
  rows[0].skills = 'x'.repeat(10001)
  assert.match(previewPdfUpdates(rows, projects).errors[0], /Shorten/)
})
test('extraction warnings require an explicit selection and spreadsheet writes leave skills untouched', () => {
  const rows = preparePdfRows([{ ...brief, warnings: ['Review omitted page.'] }], 'a.pdf', projects)
  assert.equal(rows[0].selected, false)
  const parsed = projectDescriptionsSchema.parse({
    projects: [{ projectId: 'a', description: 'CSV edit' }],
  })
  assert.equal('skills' in parsed.projects[0], false)
  assert.equal(
    projectDescriptionsSchema.safeParse({
      projects: [{ projectId: 'a', description: 'x', skills: 'x'.repeat(10001) }],
    }).success,
    false
  )
})

test('one shared brief maps to explicit hardware and software bidding teams without fuzzy guessing', () => {
  const teams = [
    { id: 'hw', name: 'Portal (Hardware Team)', description: '' },
    { id: 'sw', name: 'Portal (Software Team)', description: '' },
    { id: 'other', name: 'Different Portal', description: '' },
  ]
  const rows = preparePdfRows([brief], 'a.pdf', teams)
  assert.deepEqual(
    rows.map((r) => r.projectId),
    ['hw', 'sw']
  )
  assert.equal(rows[0].name, 'Portal')
  assert.equal(rows[0].skills, brief.skills)
  assert.deepEqual(previewPdfUpdates(rows, teams).errors, [])
  assert.equal(previewPdfUpdates(rows, teams).updates.length, 2)
})

test('automatically selects all five verified F26 title aliases and retains source text', () => {
  const pairs = [
    [
      'Participant and Intern Attendance Tracking System',
      'Participant and Intern Attendance Tracking',
    ],
    ['EPICS Alumni Tracker', 'Alumni Tracker'],
    ['BeyondNeuro – Cognitive Wellness Platform', 'Free Cognitive Wellness Platform'],
    ['Website Calendar/Event Application', 'Website Calendar/Event App'],
    ['Inventory Tracking Application', 'Inventory Tracking'],
  ]
  const targets = pairs.map(([, name], i) => ({ id: `p${i}`, name, description: '' }))
  const rows = preparePdfRows(
    pairs.map(([name]) => ({ ...brief, name })),
    'F26.pdf',
    targets
  )
  assert.deepEqual(
    rows.map((r) => r.projectId),
    targets.map((p) => p.id)
  )
  assert(rows.every((r) => r.selected && r.aliasMatched && r.skills === brief.skills))
  assert.deepEqual(
    rows.map((r) => r.name),
    pairs.map(([name]) => name)
  )
  assert.equal(previewPdfUpdates(rows, targets).updates.length, 5)
})

test('verified aliases do not guess when targets are missing, duplicated, or conflict with an exact title', () => {
  const source = { ...brief, name: 'EPICS Alumni Tracker' }
  for (const targets of [
    [{ id: 'a', name: 'Alumni Tracking System', description: '' }],
    [
      { id: 'a', name: 'Alumni Tracker', description: '' },
      { id: 'b', name: 'Alumni Tracker', description: '' },
    ],
    [
      { id: 'a', name: 'Alumni Tracker', description: '' },
      { id: 'b', name: 'EPICS Alumni Tracker', description: '' },
    ],
  ]) {
    const [row] = preparePdfRows([source], 'F26.pdf', targets)
    assert.equal(row.projectId, '')
    assert.equal(row.selected, false)
  }
})
