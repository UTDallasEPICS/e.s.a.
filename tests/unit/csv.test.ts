import { describe, expect, it } from 'vitest'
import { parseCsv, validateBidRows } from '../../app/utils/bidCsv'
import { rowsToCsv } from '../../app/utils/csvExport'
import { pickProjectForMajor, placeholderNetID } from '../../server/utils/noBid'

describe('bid file', () => {
  it('reads quotes, commas and new lines inside a cell, and Windows line ends', () => {
    expect(parseCsv('Name,Note\r\n"Doe, Jane","said ""hi""\nthere"\r\n')).toEqual([
      { Name: 'Doe, Jane', Note: 'said "hi"\nthere' },
    ])
  })
  it('skips blank lines and fills missing cells', () => {
    expect(parseCsv('A,B\n\n1\n')).toEqual([{ A: '1', B: '' }])
  })
  it('names the missing columns, but SSO ID is optional (real bid files have none)', () => {
    const missing = validateBidRows([{ Name: 'x' }]).missingColumns
    expect(missing).toContain('Enrollment')
    expect(missing).not.toContain('SSO ID')
  })
  it('an empty file is an error', () => {
    expect(validateBidRows([]).errors).toHaveLength(1)
  })
  it('export and import agree', () => {
    const rows = [
      ['Name', 'Note'],
      ['Doe, Jane', 'a "b"\nc'],
    ]
    expect(parseCsv(rowsToCsv(rows))).toEqual([{ Name: 'Doe, Jane', Note: 'a "b"\nc' }])
  })
})

describe('students with no bid', () => {
  const c = (projectId: string, type: 'SOFTWARE' | 'HARDWARE' | 'BOTH', load: number) => ({
    projectId,
    projectName: projectId,
    type,
    load,
  })
  it('go to the emptiest project that fits their major', () => {
    const all = [
      c('hw', 'HARDWARE', 0),
      c('sw-busy', 'SOFTWARE', 5),
      c('sw', 'SOFTWARE', 1),
      c('both', 'BOTH', 0),
    ]
    expect(pickProjectForMajor('CS', all)?.projectId).toBe('sw')
    expect(pickProjectForMajor('ME', all)?.projectId).toBe('hw')
    expect(pickProjectForMajor('Finance', all)?.projectId).toBe('both')
    expect(pickProjectForMajor('CS', [])).toBeNull()
  })
  it('get the same stand-in netID every time, and different people differ', () => {
    expect(placeholderNetID('Ana', 'Full')).toBe(placeholderNetID('Ana', 'Full'))
    expect(placeholderNetID('Ana', 'Full')).not.toBe(placeholderNetID('Ana', 'Full', 'a@b.c'))
    expect(placeholderNetID('李', '明')).not.toBe(placeholderNetID('王', '芳'))
  })
})
