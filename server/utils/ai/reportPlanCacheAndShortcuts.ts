/**
 * Purpose
 * Speed up frequent report requests.
 *
 * Inputs
 * - The current question, any previous plan, and model request details.
 *
 * Outputs
 * - A reusable plan or the result of a fresh planner call.
 *
 * Pseudocode
 * Check for a direct lookup or follow-up → reuse a matching plan if available → ask the model when interpretation is needed.
 */
import { createHash } from 'node:crypto'
import { normalizeQuestionText } from './questionText'
import {
  validateAcademicPlan,
  requestedAcademicChart,
  academicRows,
  type AcademicPlan,
} from './academicReport'
// Define plans for the steps below.
const plans = new Map<string, { expires: number; value: unknown }>()
// Define the helper that will cached report plan.
export async function cachedReportPlan(
  userId: string,
  model: string,
  messages: unknown,
  request: () => Promise<unknown>
) {
  // Use createHash('sha256') .update(JSON.stringify([userId, model, messages])) .digest to initialize key.
  const key = createHash('sha256')
    .update(JSON.stringify([userId, model, messages]))
    .digest('hex')
  // Use Date.now to initialize now.
  const now = Date.now()
  // Use plans.get to initialize saved.
  const saved = plans.get(key)
  // Check whether saved && saved.expires > now before running this branch.
  if (saved && saved.expires > now) return saved.value
  // Repeat the following steps for each item in plans.
  for (const [id, item] of plans) if (item.expires < now) plans.delete(id)
  // Define result for the steps below.
  const result = await request()
  // Call plans.set to run this step.
  plans.set(key, { value: result, expires: now + 10 * 60 * 1000 })
  // Check whether plans.size > 250 before running this branch.
  if (plans.size > 250) plans.delete(plans.keys().next().value!)
  // Pass result back to the caller.
  return result
}
// Define the helper that will local refinement.
export function localRefinement(previous: unknown, question: string): AcademicPlan | undefined {
  // Check whether !previous before running this branch.
  if (!previous) return
  // Define plan for the steps below.
  let plan: AcademicPlan
  try {
    // Update plan with the value on the right.
    plan = validateAcademicPlan(previous)
  } catch {
    return
  }
  // Update plan with the value on the right.
  plan = structuredClone(plan)
  // Use question .trim() .toLowerCase() .replace to initialize q.
  const q = normalizeQuestionText(question)
    .trim()
    .toLowerCase()
    .replace(/[?!.]+$/, '')
  // Check whether /^(?:show (?:the )?)?(?:next page|more|next results)$/.test(q) && ['list', 'summary'].includes(plan. before running this branch.
  if (
    /^(?:show (?:the )?)?(?:next page|more|next results)$/.test(q) &&
    ['list', 'summary'].includes(plan.view)
  ) {
    plan.offset += plan.limit
    // Pass plan back to the caller.
    return plan
  }
  // Check whether /^(?:show )?all(?: (?:results|rows|students|projects))?$/.test(q) before running this branch.
  if (/^(?:show )?all(?: (?:results|rows|students|projects))?$/.test(q)) {
    // Update plan.limit with the value on the right.
    plan.limit = 1000
    // Update plan.offset with the value on the right.
    plan.offset = 0
    // Pass plan back to the caller.
    return plan
  }
  // Check whether /^(?:and )?(?:spring|summer|fall)(?:\s+(?:20)?\d{2})?(?: instead)?$/.test(q) && !plan.calculations?. before running this branch.
  if (
    /^(?:and )?(?:spring|summer|fall)(?:\s+(?:20)?\d{2})?(?: instead)?$/.test(q) &&
    !plan.calculations?.length
  ) {
    // Update plan.filters with the value on the right.
    plan.filters = plan.filters.filter((f) => !['semester', 'academicYear'].includes(f.field))
    // Update plan.offset with the value on the right.
    plan.offset = 0
    // Pass plan back to the caller.
    return plan
  }
  // Use requestedAcademicChart to initialize style.
  const style = requestedAcademicChart(q)
  // Check whether style && /^(?:(?:make (?:it|that|this)|use|change (?:it|that|this) to) (?:a |an )?)?(?:horizontal ba before running this branch.
  if (
    style &&
    /^(?:(?:make (?:it|that|this)|use|change (?:it|that|this) to) (?:a |an )?)?(?:horizontal bar|stacked bar|polar area|pie|bar|line|area|sankey|donut|doughnut|radar|scatter|bubble)(?: (?:chart|graph))?(?: instead)?$/.test(
      q
    )
  ) {
    // Update plan.chartType with the value on the right.
    plan.chartType = style as AcademicPlan['chartType']
    // Update plan.view with the value on the right.
    plan.view = 'chart'
    // Update plan.offset with the value on the right.
    plan.offset = 0
    // Check whether ['pie', 'doughnut', 'radar', 'polarArea'].includes(style) before running this branch.
    if (['pie', 'doughnut', 'radar', 'polarArea'].includes(style)) delete plan.axes
    try {
      // Pass validateAcademicPlan(plan) back to the caller.
      return validateAcademicPlan(plan)
    } catch {
      return
    }
  }
  // Define standing for the steps below.
  const standing = q.match(
    /^only (?:the )?(first[- ]years?|freshmen|freshman|second[- ]years?|sophomores?|third[- ]years?|juniors?|fourth[- ]years?|seniors?)$/
  )?.[1]
  // Check whether standing && ['students', 'assignments', 'preferences'].includes(plan.source) before running this branch.
  if (standing && ['students', 'assignments', 'preferences'].includes(plan.source)) {
    // Define year for the steps below.
    const year = /first|fresh/.test(standing)
      ? '1st Year'
      : /second|soph/.test(standing)
        ? '2nd Year'
        : /third|junior/.test(standing)
          ? '3rd Year'
          : '4th Year'
    // Update plan.filters with the value on the right.
    plan.filters = [
      ...plan.filters.filter((f) => f.field !== 'classYear'),
      { field: 'classYear', operator: 'eq', value: year },
    ]
    // Update plan.offset with the value on the right.
    plan.offset = 0
    // Pass plan back to the caller.
    return plan
  }
  // Check whether /^(?:exclude|remove|hide) (?:the )?unknowns?(?: values)?$/.test(q) && plan.groupBy.length before running this branch.
  if (/^(?:exclude|remove|hide) (?:the )?unknowns?(?: values)?$/.test(q) && plan.groupBy.length) {
    // Update plan.filters with the value on the right.
    plan.filters = [
      ...plan.filters,
      ...plan.groupBy.map((field) => ({ field, operator: 'isNotEmpty' as const })),
    ]
    // Update plan.offset with the value on the right.
    plan.offset = 0
    // Pass plan back to the caller.
    return plan
  }
  // Use q.match to initialize top.
  const top = q.match(/^(?:show )?(top|bottom) (\d{1,3})$/)
  // Use plan.metrics.filter to initialize visible.
  const visible = plan.metrics.filter((m) => !m.hidden)
  // Check whether top && (plan.orderBy || visible.length === 1) before running this branch.
  if (top && (plan.orderBy || visible.length === 1)) {
    // Update plan.limit with the value on the right.
    plan.limit = Math.min(1000, Math.max(1, Number(top[2])))
    // Update plan.offset with the value on the right.
    plan.offset = 0
    // Update plan.orderBy with the value on the right.
    plan.orderBy = {
      field: plan.orderBy?.field ?? visible[0]!.alias,
      direction: top[1] === 'top' ? 'desc' : 'asc',
    }
    // Pass plan back to the caller.
    return plan
  }
  return
}
// Define the helper that will local lookup.
export function localLookup(question: string): unknown | undefined {
  // Use question .toLowerCase() .replace(/[?!.,]/g, ' ') .replace(/\s+/g, ' ') .trim to initialize q.
  const q = normalizeQuestionText(question)
    .toLowerCase()
    .replace(/[?!.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const directoryContact = academicRows('contacts').find((row) =>
    row.semester === '' && (q === String(row.partner).toLowerCase() ||
      (/\b(?:contact|email)\b/.test(q) && q.includes(String(row.partner).toLowerCase())))
  )
  if (directoryContact) {
    return {
      source: 'contacts', view: 'list',
      select: ['partner', 'contactName', 'contactEmail', 'effectivePeriod'],
      filters: [{ field: 'partner', operator: 'eq', value: directoryContact.partner }],
    }
  }
  if (/average for completion|workbook completion|semesters to completion|semesters reported/.test(q)) {
    const fields = ['semestersToCompletion', 'semestersReported']
    const projects = academicRows('projects')
    const project = projects.filter((row) => row.workbookTitle).find((row) =>
      [row.project, row.workbookTitle].some((name) => {
        const label = String(name).toLowerCase().replace(/[?!.,]/g, ' ').replace(/\s+/g, ' ').trim()
        return label && q.includes(label)
      })
    )
    const number = q.match(/(?:project\s*#?|#)\s*(\d+)/)?.[1]
    const filters = number || project
      ? [{ field: 'projectNumber', operator: 'eq', value: Number(number ?? project?.projectNumber) }]
      : []
    if (/\b(?:average|mean)\b/.test(q) && !/average for completion/.test(q)) {
      return {
        source: 'projects', view: 'count', filters,
        metrics: [{ function: 'avg', field: 'semestersToCompletion', alias: 'averageSemestersToCompletion' }],
      }
    }
    return {
      source: 'projects', view: 'list', limit: 100, filters,
      select: ['project', 'projectNumber', 'workbookTitle', 'workbookPartner', ...fields],
      orFilters: fields.map((field) => [{ field, operator: 'isNotEmpty' }]),
      orderBy: { field: 'projectNumber', direction: 'asc' },
    }
  }
  // Handle straightforward semester comparisons locally so the model cannot drop a term.
  const term = '(?:(?:spring|summer|fall) (?:20)?\\d{2}|(?:sp|su|fa)\\d{2})'
  const studentQuery = q.replace(/^(?:show (?:the )?student profile for|show (?:me )?details (?:for|about)|tell me about|look up|student) /, '')
  const studentName = academicRows('students').find((row) =>
    normalizeQuestionText(String(row.studentName)).toLowerCase().replace(/[?!.,]/g, ' ').replace(/\s+/g, ' ').trim() === studentQuery
  )?.studentName
  if (studentName) {
    return {
      source: 'students',
      view: 'list',
      select: ['studentName', 'email', 'semester', 'major', 'classYear', 'course', 'project', 'partner', 'skills', 'participation'],
      filters: [{ field: 'studentName', operator: 'eq', value: studentName }],
      orderBy: { field: 'semester', direction: 'desc' },
    }
  }
  const projectRows = academicRows('projects')
  const studentWorkQuestion = /\b(?:working on|worked on|how long|how many semesters|assignments|project history)\b/.test(q)
  if (studentWorkQuestion) {
    const namedStudents = [...new Set(academicRows('students').filter((row) =>
      q.includes(String(row.studentName).toLowerCase())
    ).map((row) => row.studentName))]
    if (namedStudents.length === 1) {
      const student = namedStudents[0]!
      const duration = /\b(?:how long|how many semesters)\b/.test(q)
      const projectNames = [...new Set(projectRows.map((row) => String(row.project)))]
        .filter((name) => q.includes(name.toLowerCase()))
      const filters = [{ field: 'studentName', operator: 'eq', value: student },
        ...(projectNames.length === 1 ? [{ field: 'project', operator: 'eq', value: projectNames[0] }] : [])]
      if (duration && new Set(academicRows('students').filter((row) => row.studentName === student).map((row) => row.studentId)).size === 1) {
        return {
          source: 'assignments', view: 'summary', groupBy: ['project'],
          metrics: [{ function: 'countDistinct', field: 'semester', alias: 'recordedSemesters' }],
          filters,
        }
      }
      if (!duration) {
        return {
          source: 'assignments', view: 'list',
          select: ['studentName', 'project', 'semester', 'partner', 'course', 'projectStatus', 'mentorName'],
          filters, orderBy: { field: 'semester', direction: 'desc' },
        }
      }
    }
  }
  const mentorDirectory = /^(?:(?:show|list) (?:me )?(?:all )?(?:the )?)?project mentors$/.test(q)
  const contactDirectory = /^(?:(?:show|list) (?:me )?(?:all )?(?:the )?)?project contacts$/.test(q)
  if (mentorDirectory || contactDirectory) {
    return {
      source: 'projects', view: 'list',
      select: mentorDirectory
        ? ['mentorName', 'mentorEmail', 'project', 'semester', 'partner']
        : ['project', 'semester', 'partner', 'contactName', 'contactEmail', 'contactPhone'],
      filters: [{ field: mentorDirectory ? 'mentorName' : 'contactName', operator: 'isNotEmpty' }],
      orderBy: { field: 'semester', direction: 'desc' }, limit: 1000,
    }
  }
  const partners = [...new Set(projectRows.map((row) => String(row.partner)))].filter(Boolean)
  const namedPartner = partners.find((partner) => {
    const name = normalizeQuestionText(partner).toLowerCase().replace(/[?!.,]/g, ' ').replace(/\s+/g, ' ').trim()
    return q === name || q === 'show projects and details for ' + name ||
      q === 'show all projects for ' + name || q === 'list all projects for ' + name
  })
  if (namedPartner) {
    return {
      source: 'projects',
      view: 'list',
      select: ['project', 'projectNumber', 'partner', 'semester', 'projectStatus', 'description', 'teamSize', 'contactName', 'contactEmail', 'mentorName'],
      filters: [{ field: 'partner', operator: 'eq', value: namedPartner }],
      orderBy: { field: 'semester', direction: 'desc' },
      limit: 1000,
    }
  }
  const enrollmentReflection = q.match(new RegExp(
    '^(?:give me |show me |write )?(?:a )?(?:written )?(?:reflection|summary) (?:on |of )?' +
    '(?:student enrollment|student counts?|number of students) from ' + term +
    ' (?:through|thru|to) ' + term + '(?: including (?:each|every) semester)?$'
  ))
  if (enrollmentReflection) {
    return {
      source: 'students',
      view: 'summary',
      groupBy: ['semester'],
      metrics: [{ function: 'countDistinct', field: 'studentId', alias: 'students' }],
    }
  }
  const breakdownFields: Record<string, { source: 'students' | 'projects'; field: string }> = {
    course: { source: 'students', field: 'course' },
    major: { source: 'students', field: 'major' },
    gender: { source: 'students', field: 'gender' },
    'class standing': { source: 'students', field: 'classYear' },
    'class year': { source: 'students', field: 'classYear' },
    'race and ethnicity': { source: 'students', field: 'raceEthnicity' },
    status: { source: 'projects', field: 'projectStatus' },
    'project status': { source: 'projects', field: 'projectStatus' },
    'project type': { source: 'projects', field: 'projectType' },
    partner: { source: 'projects', field: 'partner' },
  }
  const breakdown = Object.keys(breakdownFields).join('|')
  const compare = q.match(new RegExp(
    '^compare (students|(?:the )?number of students|student counts?|student enrollment|enrollments?|projects|project counts?|(?:the )?number of projects)(?: by (' + breakdown + '))? (?:between |from |in |for )?' +
    term + ' (?:and|vs|versus|to|with) ' + term + '(?: by (' + breakdown + '))?$'
  ))
  if (compare) {
    const source = compare[1]!.includes('project') ? 'projects' : 'students'
    const category = compare[2] ?? compare[3]
    const categoryField = category ? breakdownFields[category] : undefined
    if (compare[2] && compare[3] && compare[2] !== compare[3]) return
    if (categoryField && categoryField.source !== source) return
    return {
      source,
      view: 'chart',
      chartType: categoryField ? 'stackedBar' : 'bar',
      groupBy: categoryField ? ['semester', categoryField.field] : ['semester'],
      metrics: [{ function: 'countDistinct', field: source === 'projects' ? 'projectId' : 'studentId', alias: source }],
    }
  }
  // Check whether /^(?:show (?:me )?(?:a )?)?stacked bar (?:chart|graph) of students by (?:semester and course|course  before running this branch.
  if (
    /^(?:show (?:me )?(?:a )?)?stacked bar (?:chart|graph) of students by (?:semester and course|course and semester)(?: across (?:all )?semesters)?$/.test(
      q
    )
  ) {
    // Pass { source: 'students', view: 'chart', chartType: 'stackedBar', groupBy: ['semester', 'course'], metri back to the caller.
    return {
      source: 'students',
      view: 'chart',
      chartType: 'stackedBar',
      groupBy: ['semester', 'course'],
      metrics: [{ function: 'countDistinct', field: 'studentId', alias: 'students' }],
    }
  }
  // Check whether /\b(compare|versus|vs|except|exclude|only|not|major|gender|course|class|first choice|skills|percenta before running this branch.
  if (
    /\b(compare|versus|vs|except|exclude|only|not|major|gender|course|class|first choice|skills|percentage|percent|average|sum|total team|graph|chart)\b/.test(
      q
    )
  )
    return
  // Use [...new Set(academicRows('projects').map((row) => String(row.project)))].filter to initialize names.
  const names = [...new Set(academicRows('projects').map((row) => String(row.project)))].filter(
    (name) =>
      q.includes(
        name
          .toLowerCase()
          .replace(/[?!.,]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      )
  )
  // Check whether names.length === 1 before running this branch.
  if (names.length === 1) {
    if (/\b(?:contact|contacts|mentor|mentors)\b/.test(q)) {
      return {
        source: 'projects', view: 'list',
        select: ['project', 'semester', 'partner', 'contactName', 'contactEmail', 'contactPhone', 'mentorName', 'mentorEmail'],
        filters: [{ field: 'project', operator: 'eq', value: names[0] }],
        orderBy: { field: 'semester', direction: 'desc' },
      }
    }
    if (/^(?:who|which|what)\b/.test(q) && /\bpartner\b/.test(q) && /\b(?:for|of)\b/.test(q)) {
      const asksForTeamSize = /\b(?:how many students|number of students|team size)\b/.test(q)
      const additionalRequest = q.match(/\band\s+(?:also\s+)?(?:who|which|what|when|where|why|how|show|include|list)\b.*/)
      if (additionalRequest && !/^and\s+(?:also\s+)?(?:how many students|what (?:was|is) (?:the |its )?team size)\b/.test(additionalRequest[0])) return

      return {
        source: 'projects',
        view: 'list',
        select: ['project', 'projectNumber', 'partner', 'semester', ...(asksForTeamSize ? ['teamSize'] : [])],
        filters: [{ field: 'project', operator: 'eq', value: names[0] }],
      }
    }
    // Check whether /\b(?:who (?:is|was|are|were) working|who worked|team for|people (?:on|assigned to)|students (?:on|a before running this branch.
    if (
      /\b(?:who (?:is|was|are|were) working|who worked|team for|people (?:on|assigned to)|students (?:on|assigned to))\b/.test(
        q
      )
    )
      // Pass { source: 'assignments', view: 'list', select: ['studentName', 'project', 'partner', 'semester', 'co back to the caller.
      return {
        source: 'assignments',
        view: 'list',
        select: ['studentName', 'project', 'partner', 'semester', 'course', 'classYear'],
        filters: [{ field: 'project', operator: 'eq', value: names[0] }],
      }
  }
  // Use q .replace( /\b(?:spring|summer|fall)\s*(?:20)?\d{2}\b|\b20\d{2}\s*(?:spring|summer|fall)\b|\b(?:sp| to initialize clean.
  const clean = q
    .replace(
      /\b(?:spring|summer|fall)\s*(?:20)?\d{2}\b|\b20\d{2}\s*(?:spring|summer|fall)\b|\b(?:sp|su|fa)\d{2}\b|\b(?:spring|summer|fall)\b|\b20\d{2}\b/g,
      ''
    )
    .replace(
      /\b(?:please|are|is|there|enrolled|in|for|the|this|selected|semester|semesters|currently|recorded|all)\b/g,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim()
  const statusWords = 'completed|complete|finished|new|in progress|progress|returning|active|paused|on hold|withdrawn|withdraw|dropped'
  const statusCount = clean.match(new RegExp(
    '^(?:how many|count|number of|total) (?:(' + statusWords + ') projects|projects (?:were |was |have been |have |been )?(' + statusWords + '))$'
  ))
  if (statusCount) {
    const statuses: Record<string, string[]> = {
      completed: ['Completed'], complete: ['Completed'], finished: ['Completed'],
      new: ['New'], 'in progress': ['In Progress'], progress: ['In Progress'], returning: ['In Progress'],
      active: ['New', 'In Progress'], paused: ['Paused'], 'on hold': ['Paused'],
      withdrawn: ['Withdraw'], withdraw: ['Withdraw'], dropped: ['Withdraw'],
    }
    return {
      source: 'projects',
      view: 'count',
      filters: [{ field: 'projectStatus', operator: 'in', value: statuses[statusCount[1] ?? statusCount[2]!] }],
    }
  }
  // Use clean.match to initialize count.
  const count = clean.match(
    /^(?:how many|count|number of|total) (students|enrollments|projects|partners|preferences|mentors|contacts)$/
  )
  // Check whether count before running this branch.
  if (count) {
    // Define source for the steps below.
    const source = count[1] === 'enrollments' ? 'students' : count[1]
    // Pass { source, view: 'count', ...(count[1] === 'enrollments' ? { metrics: [{ function: 'count', alias: 'e back to the caller.
    return {
      source,
      view: 'count',
      ...(count[1] === 'enrollments'
        ? { metrics: [{ function: 'count', alias: 'enrollments' }] }
        : {}),
    }
  }
}
