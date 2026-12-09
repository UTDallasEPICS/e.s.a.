import assert from 'node:assert/strict'
import { test } from 'node:test'
import { previewDescriptionImport } from './descriptionImport.ts'
import { projectDescriptionsSchema } from '../../server/utils/descriptionImport.ts'
const projects = [
  { id: 'a', name: 'Web Portal', description: '' },
  { id: 'b', name: 'Sensors', description: 'Existing description' },
]
test('matches IDs and exact names, including quoted commas and line breaks', () => {
  const result = previewDescriptionImport(
    'Project ID,Project,Description\na,ignored,"Build a Python service,\nwith SQL."\n,Sensors,Arduino sensors',
    projects
  )
  assert.equal(result.errors.length, 0)
  assert.equal(result.updates.length, 2)
  assert.equal(result.updates[0].projectId, 'a')
  assert.match(result.updates[0].description, /\n/)
  assert.equal(result.updates[1].replacing, true)
})
test('supports direct spreadsheet paste', () => {
  const result = previewDescriptionImport(
    'Project\tDescription\nWeb Portal\tPython and SQL',
    projects
  )
  assert.equal(result.updates[0].projectId, 'a')
  assert.equal(result.errors.length, 0)
})
test('blank descriptions never clear stored text', () => {
  const result = previewDescriptionImport(
    'Project,Description\nSensors,\nWeb Portal,Python',
    projects
  )
  assert.equal(result.skipped, 1)
  assert.equal(result.updates.length, 1)
})
test('rejects duplicates, unknown projects, and ambiguous names', () => {
  assert.equal(
    previewDescriptionImport('Project,Description\nWeb Portal,Python\nWeb Portal,SQL', projects)
      .errors.length,
    1
  )
  assert.equal(
    previewDescriptionImport('Project,Description\nNew thing,Python', projects).errors.length,
    1
  )
  assert.equal(
    previewDescriptionImport('Project,Description\nWeb Portal,Python', [
      ...projects,
      { id: 'c', name: 'Web Portal', description: '' },
    ]).errors.length,
    1
  )
})
test('requires a Description header and limits description size', () => {
  assert.ok(previewDescriptionImport('Project,Notes\nWeb Portal,Python', projects).errors.length)
  assert.ok(
    previewDescriptionImport('Project,Description\nWeb Portal,' + 'x'.repeat(20001), projects)
      .errors.length
  )
})
test('server validation rejects empty, duplicate, and oversized updates', () => {
  assert.equal(projectDescriptionsSchema.safeParse({ projects: [] }).success, false)
  assert.equal(
    projectDescriptionsSchema.safeParse({ projects: [{ projectId: 'a', description: ' ' }] })
      .success,
    false
  )
  assert.equal(
    projectDescriptionsSchema.safeParse({
      projects: [
        { projectId: 'a', description: 'x' },
        { projectId: 'a', description: 'y' },
      ],
    }).success,
    false
  )
  assert.equal(
    projectDescriptionsSchema.safeParse({
      projects: [{ projectId: 'a', description: 'x'.repeat(20001) }],
    }).success,
    false
  )
  assert.deepEqual(
    projectDescriptionsSchema.parse({ projects: [{ projectId: 'a', description: ' Python ' }] })
      .projects,
    [{ projectId: 'a', description: 'Python' }]
  )
})

test('spreadsheet paste preserves quoted multiline descriptions', () => {
  const result = previewDescriptionImport(
    'Project\tDescription\nWeb Portal\t"Python, SQL\nand charts"',
    projects
  )
  assert.equal(result.errors.length, 0)
  assert.equal(result.updates[0].description, 'Python, SQL\nand charts')
})
