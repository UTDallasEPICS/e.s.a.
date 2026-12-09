/** Run against an isolated, seeded local test database only. Never target the normal dev server. */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHmac } from 'node:crypto'
import { preparePdfRows, previewPdfUpdates } from '../app/utils/projectPdfImport.ts'

const base = process.env.PDF_FLOW_TEST_URL
assert(
  base && /^http:\/\/(localhost|127\.0\.0\.1):3102$/.test(base),
  'Use the isolated test server on port 3102.'
)
const token = 'pdf-flow-local-token'
const signature = createHmac('sha256', 'pdf-flow-testing-secret-not-for-production-2026')
  .update(token)
  .digest('base64')
const cookie = `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}`
async function request(path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      cookie,
      ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined,
  })
  const value = await res.json()
  assert(res.ok, `${path}: ${res.status}: ${JSON.stringify(value)}`)
  return value
}
const provider = await request('/api/team-formation/skill-provider')
assert.equal(provider.defaultProvider, 'tfidf')
const unauth = await fetch(base + '/api/projects/pdf-preview', { method: 'POST' })
assert.equal(unauth.status, 401)
const semesters = await request('/api/semesters')
const semester =
  semesters.find((s: any) => s.year === 2033 && s.season === 'FALL') ??
  (await request('/api/semesters', { year: 2033, season: 'FALL' }))
const pdfPaths = process.argv.slice(2)
assert.equal(
  pdfPaths.length,
  2,
  'Pass the Wednesday and Thursday project PDF paths, in that order.'
)
const uids = Array.from({ length: 8 }, (_, i) => `pdfflow${i + 1}`)
const bids = uids.map((netId, i) => ({
  'Student Name': `PdfFlow, Student${i + 1}`,
  'Student Email': `pdf-flow-${i + 1}@example.invalid`,
  'SSO ID': netId,
  Classification: i % 4 === 0 ? 'Junior' : 'Sophomore',
  Enrollment: i % 4 === 0 ? 'EPCS 3200' : 'EPCS 2200',
  'School and Major':
    'Erik Jonsson School of Engineering and Computer Science :::: Computer Science',
  Gender: 'Male',
  'Choice 1': 'PDF Flow Partner: Digital Twister Game',
  'Choice 2': 'PDF Flow Partner: Modular Laser Workstation',
  Skills:
    i < 4
      ? 'Full-stack software application design frontend backend UI/UX web design'
      : 'Fabrication CAD 3D printing Basic Electronics Sensor integration',
}))
const imported = await request(
  `/api/team-formation/bids?semesterId=${semester.id}&meetingDay=WEDNESDAY&fileName=pdf-flow.csv`,
  bids
)
assert.equal(imported.studentsImported, 8)
let projects = await request('/api/projects')
const testNames = ['Digital Twister Game', 'Modular Laser Workstation']
const targets = projects.filter((p: any) => testNames.includes(p.name))
assert.equal(targets.length, 2)
const before = JSON.stringify(targets.map((p: any) => [p.id, p.description, p.skills]))

const reportPath = `/api/team-formation/tie-breaks?semesterId=${semester.id}&day=WEDNESDAY&maxTeamSize=4&topN=3&skillProvider=tfidf`
const baseline = await request(reportPath)
assert.equal(baseline.contested.length, 2)
for (const contest of baseline.contested) {
  assert.equal(contest.wanting.length, 8)
  assert(contest.wanting.every((candidate: any) => candidate.skillFit === null))
}

const results = []
for (const [i, day] of ['Wednesday', 'Thursday'].entries()) {
  const form = new FormData()
  form.append(
    'file',
    new Blob([await readFile(pdfPaths[i]!)], { type: 'application/pdf' }),
    `${day} Projects.pdf`
  )
  const result = await request('/api/projects/pdf-preview', form)
  assert.equal(result.projects.length, day === 'Wednesday' ? 16 : 14)
  assert(result.projects.every((p: any) => p.description && p.skills && !p.warnings.length))
  results.push(result)
}
projects = await request('/api/projects')
assert.equal(
  JSON.stringify(
    projects
      .filter((p: any) => testNames.includes(p.name))
      .map((p: any) => [p.id, p.description, p.skills])
  ),
  before,
  'Preview must not save'
)
const rows = preparePdfRows(results[0].projects, 'Wednesday Projects.pdf', projects)
rows.forEach((row) => (row.selected = testNames.includes(row.name)))
const preview = previewPdfUpdates(rows, projects)
assert.deepEqual(preview.errors, [])
assert.equal(preview.updates.length, 2)
const saved = await request('/api/projects/descriptions', { projects: preview.updates })
assert.equal(saved.updated, 2)
projects = await request('/api/projects')
for (const update of preview.updates) {
  const record = projects.find((p: any) => p.id === update.projectId)
  assert.equal(record.description, update.description)
  assert.equal(record.skills, update.skills)
}
const rollback = await fetch(base + '/api/projects/descriptions', {
  method: 'POST',
  headers: { cookie, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    projects: [
      { ...preview.updates[0], description: 'Must roll back' },
      { projectId: 'missing-pdf-flow-project', description: 'Unknown' },
    ],
  }),
})
assert.equal(rollback.status, 400)
projects = await request('/api/projects')
assert.equal(
  projects.find((p: any) => p.id === preview.updates[0].projectId).description,
  preview.updates[0].description
)
// Existing CSV writes must not erase the explicit PDF skills field.
await request('/api/projects/descriptions', {
  projects: [
    { projectId: preview.updates[0].projectId, description: preview.updates[0].description },
  ],
})
projects = await request('/api/projects')
assert.equal(
  projects.find((p: any) => p.id === preview.updates[0].projectId).skills,
  preview.updates[0].skills
)
const bad = new FormData()
bad.append('file', new Blob(['not a pdf']), 'bad.pdf')
const badResponse = await fetch(base + '/api/projects/pdf-preview', {
  method: 'POST',
  headers: { cookie },
  body: bad,
})
assert.equal(badResponse.status, 422)

const generate = () =>
  request('/api/team-formation/generate', {
    semesterId: semester.id,
    day: 'WEDNESDAY',
    skillProvider: 'tfidf',
    config: {
      min_team_size: 4,
      max_team_size: 4,
      min_upperclass_per_project: 1,
      prioritize_3200_first_choice: true,
    },
  })
const generated = await generate()
assert.equal(generated.skillTieBreak.provider, 'tfidf')
const members = Object.values(generated.teamAssignments).flat() as any[]
assert.equal(members.length, 8)
assert.equal(new Set(members.map((p) => p.id)).size, 8)
assert.equal(Object.keys(generated.teamAssignments).length, 2)
assert(Object.values(generated.teamAssignments).every((team: any) => team.length === 4))
const report = await request(reportPath)
assert.equal(report.skillSource, 'tfidf')
assert.equal(report.contested.length, 2)
const rosters = Object.entries(generated.teamAssignments).map(
  ([teamId, people]: [string, any]) => ({
    teamId,
    project: generated.teamMeta[teamId].projectName,
    students: people.map((p: any) => p.netID).sort(),
  })
)
for (const [i, title] of testNames.entries()) {
  const roster = rosters.find((team) => team.project === title)
  assert.deepEqual(roster?.students, uids.slice(i * 4, i * 4 + 4))
  const contest = report.contested.find((entry: any) => entry.projectName === title)
  assert.equal(contest.wanting.length, 8)
  assert.equal(contest.seats, 4)
  assert.equal(contest.skillMethod, 'tfidf')
  const placed = contest.wanting.filter((c: any) => c.placedHere)
  const displaced = contest.wanting.filter((c: any) => !c.placedHere)
  assert(placed.every((c: any) => c.skillFit > 0))
  assert(
    Math.min(...placed.map((c: any) => c.skillFit)) >
      Math.max(...displaced.map((c: any) => c.skillFit))
  )
  assert(contest.wanting.some((c: any) => c.why?.startsWith('better skill fit')))
}
console.log(
  JSON.stringify(
    {
      semesterId: semester.id,
      extracted: results.map((r) => r.projects.length),
      rosters,
      contested: report.contested.map((c: any) => ({
        project: c.projectName,
        seats: c.seats,
        candidates: c.wanting.length,
        method: c.skillMethod,
        placedScores: c.wanting.filter((p: any) => p.placedHere).map((p: any) => p.skillFit),
        otherScores: c.wanting.filter((p: any) => !p.placedHere).map((p: any) => p.skillFit),
      })),
    },
    null,
    2
  )
)
