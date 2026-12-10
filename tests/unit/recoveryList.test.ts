import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recoveryListProblem } from '#shared/recoveryList'
import { readRecoveryList, StaleRecoveryError, writeRecoveryList } from '#server/utils/recoveryList'

const student = { key: 'student:s1', type: 'student', deletedAt: '2026-12-09', record: { id: 's1', name: 'Test Person' } }

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'esa-recovery-'))
  process.env.ESA_RECOVERY_FILE = join(dir, 'recovery.json')
})
afterEach(() => {
  delete process.env.ESA_RECOVERY_FILE
  rmSync(dir, { recursive: true, force: true })
})

describe('Recovery list on the server', () => {
  it('starts empty, then saves and reads back, readable only by its owner', () => {
    expect(readRecoveryList()).toEqual({ items: [], removals: [], savedAt: null })
    const savedAt = writeRecoveryList({ items: [student], removals: [] }, null)
    expect(readRecoveryList()).toEqual({ items: [student], removals: [], savedAt })
    expect(statSync(process.env.ESA_RECOVERY_FILE!).mode & 0o777).toBe(0o600)
  })

  it('refuses a save made from an out-of-date copy', () => {
    const first = writeRecoveryList({ items: [student], removals: [] }, null)
    // A second browser that read the list before the first save.
    expect(() => writeRecoveryList({ items: [], removals: [] }, null)).toThrow(StaleRecoveryError)
    const second = writeRecoveryList({ items: [], removals: [] }, first)
    expect(second > first).toBe(true)
    expect(() => writeRecoveryList({ items: [student], removals: [] }, first)).toThrow(StaleRecoveryError)
    expect(readRecoveryList().items).toEqual([])
  })
})

describe('Recovery list shape', () => {
  it('accepts a real list', () => {
    expect(recoveryListProblem({ items: [student], removals: [{ id: 'r1' }] })).toBeNull()
  })
  it.each([
    ['not an object', null],
    ['missing lists', { items: [] }],
    ['an empty item', { items: [null], removals: [] }],
    ['a wrong type', { items: [{ ...student, type: 'team' }], removals: [] }],
    ['a record with no id', { items: [{ ...student, record: { name: 'x' } }], removals: [] }],
    ['a removal that is not a record', { items: [], removals: ['x'] }],
  ])('refuses %s', (_label, list) => {
    expect(recoveryListProblem(list)).not.toBeNull()
  })
})
