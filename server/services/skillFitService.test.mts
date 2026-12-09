import assert from 'node:assert/strict'
import {test, afterEach} from 'node:test'
import {computeSkillScoresDetailed, parseJevResponse, resolveProvider} from './skillFitService.ts'

const originalOffline = process.env.SKILL_SCORING_OFFLINE
const originalFetch = globalThis.fetch
const originalKey = process.env.OPENROUTER_API_KEY
const originalProvider = process.env.SKILL_TIEBREAK_PROVIDER
const reply = {answers: {skill_fit: {type: 'score', score: 2.8, confidence: 0.8,
  probabilities: {'0': 0, '1': 0, '2': 0.2, '3': 0.8}}}}
const students = (suffix: string) => [
  {id: `a-${suffix}`, skills: `Python SQL ${suffix}`, choices: ['A']},
  {id: `b-${suffix}`, skills: `Welding CAD ${suffix}`, choices: ['A']},
]
const projects = (description: string) => [{name: 'A', description}]
afterEach(() => {
  if (originalOffline === undefined) delete process.env.SKILL_SCORING_OFFLINE
  else process.env.SKILL_SCORING_OFFLINE = originalOffline
  globalThis.fetch = originalFetch
  if (originalKey === undefined) delete process.env.OPENROUTER_API_KEY
  else process.env.OPENROUTER_API_KEY = originalKey
  if (originalProvider === undefined) delete process.env.SKILL_TIEBREAK_PROVIDER
  else process.env.SKILL_TIEBREAK_PROVIDER = originalProvider
})

test('JEV is selected only when configured; explicit TF-IDF remains offline', () => {
  delete process.env.SKILL_TIEBREAK_PROVIDER
  delete process.env.OPENROUTER_API_KEY
  assert.equal(resolveProvider(), 'tfidf')
  process.env.OPENROUTER_API_KEY = 'fake'
  assert.equal(resolveProvider(), 'jev')
  assert.equal(resolveProvider('tfidf'), 'tfidf')
})

test('validates probabilities, finite scores, and typed responses', () => {
  assert.equal(parseJevResponse(reply), 2.8)
  for (const patch of [{score: true}, {score: NaN}, {score: 1}, {confidence: Infinity},
    {probabilities: {'0': 1}}, {probabilities: {'0': .8, '1': .8, '2': 0, '3': 0}}]) {
    const data = structuredClone(reply)
    Object.assign(data.answers.skill_fit, patch)
    assert.throws(() => parseJevResponse(data))
  }
  assert.throws(() => parseJevResponse({}))
})

test('sends descriptions, normalizes, caches, and invalidates on edits', async () => {
  let calls = 0
  globalThis.fetch = async (_url, options) => {
    const payload = JSON.parse(String(options?.body))
    assert.equal(payload.model, 'typesafe/jev-1.14')
    assert.match(payload.state.project_description, /Python/)
    assert.equal(payload.state.project_skills, undefined)
    calls++
    return Response.json(reply)
  }
  const input = students('cache')
  const first = await computeSkillScoresDetailed('jev', input, projects('Python SQL dashboard'), 1)
  assert.equal(first.stats.projectsScored, 1)
  assert.equal(first.scores[input[0].id].A, 2.8 / 3)
  await computeSkillScoresDetailed('jev', input, projects('Python SQL dashboard'), 1)
  assert.equal(calls, 2)
  await computeSkillScoresDetailed('jev', input, projects('Python SQL dashboard, edited'), 1)
  assert.equal(calls, 4)
})

test('one failed candidate falls back for the entire project, without retrying', async () => {
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    return calls === 1 ? Response.json(reply) : new Response('', {status: 503})
  }
  const input = students('failure')
  const result = await computeSkillScoresDetailed('jev', input, projects('Python failure'), 1)
  assert.deepEqual(result.scores, {})
  assert.equal(result.stats.provider, 'tfidf')
  assert.deepEqual(result.stats.projectsFellBack, ['A'])
  await computeSkillScoresDetailed('jev', input, projects('Python failure'), 1)
  assert.equal(calls, 2)
})

test('invalid JSON, malformed answers, and timeouts use the local fallback', async () => {
  const cases = [
    async () => new Response('bad json'),
    async () => Response.json({answers: {}}),
    async () => { throw new DOMException('timeout', 'TimeoutError') },
  ]
  for (let i = 0; i < cases.length; i++) {
    globalThis.fetch = cases[i]
    const result = await computeSkillScoresDetailed('jev', students(`invalid-${i}`), projects(`Python invalid ${i}`), 1)
    assert.deepEqual(result.scores, {})
    assert.equal(result.stats.projectsFellBack.length, 1)
  }
})

test('empty descriptions and local-only mode make no network requests', async () => {
  globalThis.fetch = async () => { throw new Error('Network forbidden') }
  const result = await computeSkillScoresDetailed('jev', students('empty'), projects(''), 1)
  assert.deepEqual(result.scores, {})
  assert.deepEqual(result.stats.missingDescriptionProjects, ['A'])
  const local = await computeSkillScoresDetailed('tfidf', students('local'), projects('Python'), 1)
  assert.deepEqual(local.scores, {})
})

test('missing student skills do not hide project contention', async () => {
  let calls = 0
  globalThis.fetch = async () => { calls++; return Response.json(reply) }
  const input = students('missing-student')
  input[1].skills = ''
  const result = await computeSkillScoresDetailed('jev', input, projects('Python missing student'), 1)
  assert.equal(result.stats.contestedProjects, 1)
  assert.equal(calls, 1)
  assert.equal(result.scores[input[1].id], undefined)
})


test('local preview override blocks model calls even when JEV is requested explicitly', async () => {
  process.env.SKILL_SCORING_OFFLINE = 'true'
  process.env.OPENROUTER_API_KEY = 'fake'
  globalThis.fetch = async () => { throw new Error('Network forbidden') }
  assert.equal(resolveProvider('jev'), 'tfidf')
  const result = await computeSkillScoresDetailed('jev', students('offline-override'), projects('Python service'), 1)
  assert.deepEqual(result.scores, {})
  assert.equal(result.stats.provider, 'tfidf')
})
