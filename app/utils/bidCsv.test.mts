import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseCsv, validateBidRows } from './bidCsv.ts'
import { placeholderNetID } from '../../server/utils/noBid.ts'

const header = 'Student Name,Student Email,Classification,Enrollment,School and Major,Gender,Choice 1'
test('accepts the real bid format without any SSO ID column', () => {
  const rows = parseCsv(`${header}\n"Student, Example",example@example.invalid,Junior,EPCS 3200,Computer Science,Male,Partner: Project`)
  assert.deepEqual(validateBidRows(rows), { errors: [], missingColumns: [], rowCount: 1 })
  assert.equal(rows[0]['SSO ID'], undefined)
})
test('accepts blank SSO IDs and name-only identities without making unrelated columns optional', () => {
  const rows = parseCsv(`${header},SSO ID\n"Student, Example",,Junior,EPCS 3200,Computer Science,Male,Partner: Project,`)
  assert.deepEqual(validateBidRows(rows).missingColumns, [])
  assert.deepEqual(validateBidRows(rows).errors, [])
  delete rows[0].Enrollment
  assert.deepEqual(validateBidRows(rows).missingColumns, ['Enrollment'])
})
test('fallback identity is stable on repeat imports and separates different emails', () => {
  const first = placeholderNetID('Example', 'Student', 'example@example.invalid')
  assert.equal(first, placeholderNetID('Example', 'Student', 'example@example.invalid'))
  assert.notEqual(first, placeholderNetID('Example', 'Student', 'other@example.invalid'))
  assert.equal(placeholderNetID('Example', 'Student'), placeholderNetID('Example', 'Student'))
  assert.match(first, /^nobid-/)
})
