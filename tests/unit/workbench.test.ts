import { describe, expect, it } from 'vitest'
import {
  moveDirection,
  moveRuleWarnings,
  ordinal,
  pickLevelIndex,
  placementChanges,
  swapRuleWarnings,
} from '../../app/utils/workbench'

const rules = { minSize: 4, maxSize: 6, min3200: 1, max3200: 2 }
const team = (name: string, size: number, count3200: number) => ({ name, size, count3200 })
const student = (over = {}) => ({ firstName: 'Ana', is3200: false, locked: false, ...over })

describe('ordinal', () => {
  it.each([
    [1, '1st'],
    [2, '2nd'],
    [3, '3rd'],
    [4, '4th'],
    [11, '11th'],
    [12, '12th'],
    [13, '13th'],
    [21, '21st'],
    [22, '22nd'],
    [111, '111th'],
  ])('%i is %s', (n, text) => expect(ordinal(n)).toBe(text))
})

describe('moveDirection', () => {
  it('goes by rank, and not picking is below any pick', () => {
    expect(moveDirection(3, 1)).toBe('better')
    expect(moveDirection(1, 3)).toBe('worse')
    expect(moveDirection(2, 2)).toBe('same')
    expect(moveDirection(undefined, 6)).toBe('better')
    expect(moveDirection(6, undefined)).toBe('worse')
    expect(moveDirection(undefined, undefined)).toBe('same')
  })
})

describe('pickLevelIndex', () => {
  it('has a level for 1st to 3rd, one for the rest, and one for not picked', () => {
    expect([1, 2, 3, 4, 5, 6, undefined].map(pickLevelIndex)).toEqual([0, 1, 2, 3, 3, 3, 4])
  })
})

describe('moveRuleWarnings', () => {
  it('says nothing when the move is fine', () => {
    expect(moveRuleWarnings(student(), team('A', 5, 1), team('B', 5, 1), rules)).toEqual([])
  })
  it('warns when the new team would be over the maximum', () => {
    expect(moveRuleWarnings(student(), team('A', 5, 1), team('B', 6, 1), rules)).toEqual([
      'B would have 7 members (max 6)',
    ])
  })
  it('warns when the old team would be under the minimum', () => {
    expect(moveRuleWarnings(student(), team('A', 4, 1), team('B', 4, 1), rules)).toEqual([
      'A would drop to 3 members (min 4)',
    ])
  })
  it('checks the 3200 range on both sides, only for a 3200', () => {
    const [a, b] = [team('A', 5, 1), team('B', 4, 2)]
    expect(moveRuleWarnings(student({ is3200: true }), a, b, rules)).toEqual([
      'A would have 0 3200s (min 1)',
      'B would have 3 3200s (max 2)',
    ])
    expect(moveRuleWarnings(student(), a, b, rules)).toEqual([])
  })
  it('warns about a locked student', () => {
    expect(
      moveRuleWarnings(student({ locked: true }), team('A', 5, 1), team('B', 4, 1), rules)
    ).toEqual(['Ana is locked and stays locked on the new team'])
  })
  it('lists every problem at once', () => {
    const w = moveRuleWarnings(
      student({ is3200: true, locked: true }),
      team('A', 4, 1),
      team('B', 6, 2),
      rules
    )
    expect(w).toHaveLength(5)
  })
})

describe('swapRuleWarnings', () => {
  const [a, b] = [team('A', 4, 1), team('B', 6, 2)]
  it('ignores team sizes, which a swap never changes', () => {
    expect(swapRuleWarnings(student(), student(), a, b, rules)).toEqual([])
  })
  it('is fine when both are 3200s', () => {
    const s = student({ is3200: true })
    expect(swapRuleWarnings(s, s, a, b, rules)).toEqual([])
  })
  it('checks the 3200 range whichever side the 3200 is on', () => {
    const s = student({ is3200: true })
    expect(swapRuleWarnings(s, student(), a, b, rules)).toEqual([
      'A would have 0 3200s (min 1)',
      'B would have 3 3200s (max 2)',
    ])
    expect(swapRuleWarnings(student(), s, b, a, rules)).toEqual([
      'A would have 0 3200s (min 1)',
      'B would have 3 3200s (max 2)',
    ])
  })
})

describe('placementChanges', () => {
  it('finds who moved, and where from', () => {
    const now = [
      { teamId: 't1', studentIds: ['stayed', 'moved'] },
      { teamId: 't2', studentIds: ['new', 'fromDeleted'] },
    ]
    const before = { stayed: 't1', moved: 't2', gone: 't1', fromDeleted: 't9' }
    expect([...placementChanges(before, now)]).toEqual([['moved', { from: 't2', to: 't1' }]])
  })
  it('is empty with nothing to compare', () => {
    expect(placementChanges({}, [{ teamId: 't1', studentIds: ['a'] }]).size).toBe(0)
  })
})
