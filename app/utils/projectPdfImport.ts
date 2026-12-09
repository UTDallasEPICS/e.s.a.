import type { ExtractedProjectBrief } from '../../server/services/projectPdfService'

type ProjectIdentity = { id: string; name: string; description: string; skills?: string }
export type PdfImportRow = ExtractedProjectBrief & {
  sourceFile: string
  projectId: string
  selected: boolean
  targetName?: string
  aliasMatched?: boolean
}
const normalized = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase()

// Verified against the F26 source PDFs and bid choice labels. Directional and exact:
// adding an alias does not allow substring matches or invent a project identity.
const verifiedTitleAliases = new Map(
  [
    [
      'Participant and Intern Attendance Tracking System',
      'Participant and Intern Attendance Tracking',
    ],
    ['EPICS Alumni Tracker', 'Alumni Tracker'],
    ['BeyondNeuro – Cognitive Wellness Platform', 'Free Cognitive Wellness Platform'],
    ['Website Calendar/Event Application', 'Website Calendar/Event App'],
    ['Inventory Tracking Application', 'Inventory Tracking'],
  ].map(([source, target]) => [normalized(source!), normalized(target!)])
)

/** Unique exact names, reviewed aliases and explicit team variants only. Never fuzzy-match. */
export function preparePdfRows(
  briefs: ExtractedProjectBrief[],
  sourceFile: string,
  projects: ProjectIdentity[]
): PdfImportRow[] {
  return briefs.flatMap((brief) => {
    const sourceName = normalized(brief.name)
    const alias = verifiedTitleAliases.get(sourceName)
    const acceptedNames = new Set([sourceName, ...(alias ? [alias] : [])])
    const matches = projects.filter((p) => acceptedNames.has(normalized(p.name)))
    const variants = projects.filter((p) => {
      const base = p.name.replace(/\s*\((?:Hardware|Software)\s+Team\)\s*$/i, '')
      return base !== p.name && acceptedNames.has(normalized(base))
    })
    // Only explicit suffixes qualify; no fuzzy title or inferred skill matching.
    const targets = variants.length ? variants : matches.length === 1 ? matches : [undefined]
    return targets.map((target) => ({
      ...brief,
      sourceFile,
      projectId: target?.id ?? '',
      selected: !!target && !brief.warnings.length,
      ...(variants.length && target ? { targetName: target.name } : {}),
      ...(!variants.length && target && normalized(target.name) !== sourceName
        ? { aliasMatched: true }
        : {}),
    }))
  })
}

export function combinedPdfDescription(row: Pick<ExtractedProjectBrief, 'description' | 'skills'>) {
  return [
    row.description.trim(),
    row.skills.trim() && `Requested skills and qualifications:\n${row.skills.trim()}`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function previewPdfUpdates(rows: PdfImportRow[], projects: ProjectIdentity[]) {
  const updates: { projectId: string; description: string; skills: string }[] = []
  const errors: string[] = []
  const seen = new Set<string>()
  let replacing = 0
  for (const row of rows.filter((row) => row.selected)) {
    const project = projects.find((p) => p.id === row.projectId)
    if (!project) {
      errors.push(`Choose a database project for "${row.name}" or uncheck it.`)
      continue
    }
    if (seen.has(project.id)) {
      errors.push(`"${project.name}" is selected more than once. Keep only one brief for it.`)
      continue
    }
    seen.add(project.id)
    const description = combinedPdfDescription(row),
      skills = row.skills.trim()
    if (!row.description.trim() || !skills) {
      errors.push(`Review "${row.name}": both description and requested skills are required.`)
      continue
    }
    if (description.length > 20000 || skills.length > 10000) {
      errors.push(`Shorten the extracted text for "${row.name}" before saving.`)
      continue
    }
    if (project.description.trim() || project.skills?.trim()) replacing++
    updates.push({ projectId: project.id, description, skills })
  }
  if (updates.length > 1000) errors.push('Save at most 1,000 projects at a time.')
  return { updates, errors, replacing }
}
