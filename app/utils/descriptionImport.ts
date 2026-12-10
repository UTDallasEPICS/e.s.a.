import { parseCsv } from './bidCsv.ts'

type ProjectIdentity = { id: string; name: string; description: string }
export type DescriptionUpdate = {
  projectId: string
  name: string
  description: string
  replacing: boolean
}

/** Match only exact IDs or unique exact names. Never infer a project from fuzzy text. */
export function previewDescriptionImport(csv: string, projects: ProjectIdentity[]) {
  // Spreadsheet paste uses tab separators; file uploads usually use CSV.
  const text = csv.replace(/^\uFEFF/, '')
  const firstLine = text.split(/\r?\n/)[0] ?? ''
  // Convert only separators outside quoted cells, preserving multiline text.
  let normalized = text
  if (firstLine.includes('\t')) {
    let quoted = false
    normalized = ''
    for (let i = 0; i < text.length; i++) {
      const char = text[i]!
      if (char === '"') {
        normalized += char
        if (quoted && text[i + 1] === '"') {
          normalized += text[++i]
          continue
        }
        quoted = !quoted
      } else normalized += char === '\t' && !quoted ? ',' : char
    }
  }
  const rows = parseCsv(normalized)
  const updates: DescriptionUpdate[] = [],
    errors: string[] = []
  const seen = new Set<string>()
  let skipped = 0
  if (!rows.length)
    return {
      updates,
      errors: ['Provide a CSV with Project ID or Project, and Description columns.'],
      skipped,
    }
  for (const [i, row] of rows.entries()) {
    const fields = Object.fromEntries(
      Object.entries(row).map(([k, v]) => [k.toLowerCase().trim(), v])
    )
    if (!('description' in fields)) {
      errors.push('A Description column is required.')
      break
    }
    const description = fields.description.trim()
    if (!description) {
      skipped++
      continue
    }
    const id = fields['project id'] ?? fields.projectid ?? '',
      name = fields.project ?? fields['project name'] ?? ''
    const matches = id
      ? projects.filter((p) => p.id === id)
      : projects.filter((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase())
    if (matches.length !== 1) {
      errors.push(
        `Row ${i + 2}: ${matches.length ? 'ambiguous' : 'unknown'} project "${id || name}". Use the Project ID from the template.`
      )
      continue
    }
    const project = matches[0]!
    if (seen.has(project.id)) {
      errors.push(`Row ${i + 2}: duplicate project "${project.name}".`)
      continue
    }
    if (description.length > 20000) {
      errors.push(`Row ${i + 2}: description exceeds 20,000 characters.`)
      continue
    }
    seen.add(project.id)
    updates.push({
      projectId: project.id,
      name: project.name,
      description,
      replacing: !!project.description.trim(),
    })
  }
  if (rows.length > 1000) errors.push('Import at most 1,000 rows at a time.')
  return { updates, errors, skipped }
}
