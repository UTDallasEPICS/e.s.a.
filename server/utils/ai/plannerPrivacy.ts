/**
 * Purpose
 * Keep people's names and contact details on this server when the AI planner is called.
 *
 * Inputs
 * - The report data for this request (students, partner contacts, project mentors).
 *
 * Outputs
 * - mask(text): the same text with every known person's name, email, NetID and phone swapped for a
 *   placeholder such as PERSON_0042.
 * - unmask(text): the planner's answer with those placeholders put back, so filters still match.
 *
 * Pseudocode
 * Collect every person-identifying string → give each person a stable placeholder → walk the text
 * word by word and replace any run of words that spells a known person → put real values back in
 * the reply.
 *
 * Project and partner (organization) names are left as they are: the planner needs them to match
 * questions like "who is on the Library app project", and they name organizations, not people.
 * A first name on its own ("what project is Maria on") is not replaced, because single words collide
 * with majors, project names and ordinary English.
 */
import type { ReportData } from './academicReportData'

const placeholderPattern = /\bPERSON_(\d{4,6})\b/g
// A "word" keeps the characters of emails, NetIDs and hyphenated or apostrophe names together.
const wordPattern = /[\p{L}\p{M}\p{N}'’.@_+-]+/gu
// What may sit between the words of one name: spaces, a comma (last-name-first), quotes or brackets
// around a nickname.
const nameGap = /^[\s,()"'“”‘’]*$/
const phonePattern = /\+?\(?\d[\d\s().-]{5,}\d/g
const maxNameWords = 6

/** Builds mask/unmask functions for one request's data. */
export function plannerNameMask(data: ReportData) {
  const people = collectPeople(data)
  const tokenForWords = new Map<string, string>()
  const tokenForPhone = new Map<string, string>()
  const canonicalFor = new Map<string, string>()
  const tokenForCanonical = new Map<string, string>()
  // Each hidden value gets back exactly what it stood for: every spelling of a person's name comes
  // back as their name, and an email, NetID, phone or handle comes back as itself, so a planner
  // filter on netID or email still matches.
  const entries: { canonical: string; variant: string }[] = []
  for (const person of people) {
    for (const variant of person.variants) {
      entries.push({ canonical: isNameLike(variant) ? person.canonical : variant, variant })
    }
  }
  // Stable order so the same value gets the same placeholder on every request, which keeps the
  // plan cache useful.
  const canonicals = [...new Set(entries.map((e) => e.canonical))].sort()
  canonicals.forEach((canonical, index) => {
    const token = `PERSON_${String(index + 1).padStart(4, '0')}`
    tokenForCanonical.set(canonical, token)
    canonicalFor.set(token, canonical)
  })
  for (const { canonical, variant } of entries) {
    const token = tokenForCanonical.get(canonical)!
    const key = isPhone(variant) ? digits(variant) : wordKey(variant)
    const map = isPhone(variant) ? tokenForPhone : tokenForWords
    if (key && !map.has(key)) map.set(key, token)
  }

  function maskWords(text: string): string {
    // Text is often JSON-encoded, where "list\nZelda" would read as the word "nZelda". Scan a copy
    // with escape sequences blanked to spaces (same length, so positions still line up).
    const scan = text.replace(/\\[nrtbf"\\/]/g, '  ')
    const words = [...scan.matchAll(wordPattern)].map((m) => ({
      start: m.index!,
      end: m.index! + m[0].length,
      key: normalizeWord(m[0]),
    }))
    let out = ''
    let cursor = 0
    for (let i = 0; i < words.length; ) {
      let matched = 0
      let token: string | undefined
      let key = ''
      for (let n = 1; n <= maxNameWords && i + n <= words.length; n++) {
        const word = words[i + n - 1]!
        if (n > 1 && !nameGap.test(scan.slice(words[i + n - 2]!.end, word.start))) break
        key = n === 1 ? word.key : `${key} ${word.key}`
        const found = tokenForWords.get(key)
        if (found) {
          token = found
          matched = n
        }
      }
      if (!token) {
        i++
        continue
      }
      const first = words[i]!
      const last = words[i + matched - 1]!
      // Keep sentence punctuation that the word pattern swallowed (a trailing "." after a name).
      const raw = text.slice(first.start, last.end)
      const trail = raw.match(/[.'’_-]+$/)?.[0] ?? ''
      out += text.slice(cursor, first.start) + token + trail
      cursor = last.end
      i += matched
    }
    return out + text.slice(cursor)
  }

  return {
    size: canonicals.length,
    mask(text: string): string {
      const named = maskWords(text)
      return named.replace(phonePattern, (found) => tokenForPhone.get(digits(found)) ?? found)
    },
    unmask(text: string): string {
      return text.replace(placeholderPattern, (token) => {
        const value = canonicalFor.get(token)
        // Real names go back into a JSON string, so escape them the way JSON.stringify would.
        return value === undefined ? token : JSON.stringify(value).slice(1, -1)
      })
    },
  }
}

/** Masks every message's text. */
export function maskMessages<T extends { content: string }>(
  messages: T[],
  mask: (text: string) => string
): T[] {
  return messages.map((message) => ({ ...message, content: mask(message.content) }))
}

type Person = { canonical: string; variants: string[] }

function collectPeople(data: ReportData): Person[] {
  const people: Person[] = []
  const add = (...values: unknown[]) => {
    const kept: string[] = []
    for (const v of values) {
      const isHandle = v instanceof Handle
      const text = isHandle ? v.value : typeof v === 'string' ? v : undefined
      if (text === undefined) continue
      const clean = text.trim().replace(/\s+/g, ' ')
      if (isHandle || identifying(clean)) kept.push(clean)
    }
    if (!kept.length) return
    people.push({ canonical: kept[0]!, variants: [...new Set(kept)] })
  }
  const nameForms = (first?: unknown, last?: unknown) =>
    typeof first === 'string' && typeof last === 'string' && first.trim() && last.trim()
      ? [`${first.trim()} ${last.trim()}`, `${last.trim()} ${first.trim()}`]
      : []

  for (const s of data.students ?? []) {
    add(s.name, ...nameForms(s.firstName, s.lastName), s.email, s.netID)
    add(handle(s.github))
    add(handle(s.discord))
  }
  for (const s of data._seedStudents ?? []) add(...nameForms(s.firstName, s.lastName), s.email, s.netID)
  // Includes students hidden in Recovery, who aren't in the browser's records but can still be
  // named in a question.
  for (const s of data._database?.students ?? []) {
    add(...nameForms(s.firstName, s.lastName), s.email, s.netID)
    add(handle(s.github))
    add(handle(s.discord))
  }
  for (const c of data._database?.contacts ?? []) {
    add(c.name, c.email)
    add(c.phone)
  }
  for (const p of data.partners ?? []) {
    add(p.contact)
    add(p.email)
    add(p.phone)
  }
  for (const p of data.projects ?? []) {
    add(p.mentorName, p.mentorEmail)
    for (const d of p.semesterDetails ?? []) {
      add(d.contactName, d.contactEmail)
      add(d.contactPhone)
      add(d.mentorName, d.mentorEmail)
    }
  }
  return people
}

/**
 * True for strings that point at one person: an email, a phone number, an ID with digits (NetID),
 * or a name of two or more words. Single plain words are skipped (see the note at the top).
 */
function identifying(value: string): boolean {
  if (value.length < 4 || value.length > 200) return false
  if (/^(?:unknown|n\/?a|none|tbd|-+)$/i.test(value)) return false
  if (value.includes('@')) return true
  if (isPhone(value)) return true
  if (/^[a-z]{2,}\d{3,}$/i.test(value)) return true
  return (value.match(wordPattern) ?? []).filter((w) => /\p{L}/u.test(w)).length >= 2
}

// GitHub and Discord usernames are one word, which identifying() would skip, so they're marked as
// handles. A handle that is an ordinary word ("design") is still hidden, at the cost of hiding that
// word if it appears in a question; that's the safer side.
class Handle {
  constructor(readonly value: string) {}
}
function handle(value: unknown) {
  if (typeof value !== 'string') return undefined
  const v = value
    .trim()
    .replace(/^@/, '')
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\/$/, '')
  if (v.length < 3 || /\s/.test(v) || /^(?:unknown|none|n\/a)$/i.test(v)) return undefined
  return new Handle(v)
}

function isNameLike(value: string) {
  return !value.includes('@') && !isPhone(value) && !/^[a-z]{2,}\d{3,}$/i.test(value) && /\s/.test(value)
}

function isPhone(value: string) {
  return /^\+?[\d\s().-]{7,}$/.test(value) && digits(value).length >= 7
}

function digits(value: string) {
  return value.replace(/\D/g, '')
}

function normalizeWord(word: string) {
  // "Smith's" is still Smith.
  return word
    .toLowerCase()
    .replace(/['’]s$/, '')
    .replace(/^[.'’_-]+|[.'’_-]+$/g, '')
}

function wordKey(value: string) {
  return (value.match(wordPattern) ?? []).map(normalizeWord).filter(Boolean).join(' ')
}
