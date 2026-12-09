import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import type { RecoveryList } from '#shared/recoveryList'

// The Recovery list used to live in each browser's localStorage, so a student one coordinator
// removed still showed for everyone else (and in their AI answers), and clearing site data lost
// the list. It's saved here instead, in a local file. It holds copies of student records (names,
// emails), so it sits in local-data/, which is git-ignored and docker-ignored.
//
// Which file: ESA_RECOVERY_FILE if set (the browser tests use a throwaway one), else
// local-data/recovery.json.

export const MAX_RECOVERY_BYTES = 5 * 1024 * 1024

export function recoveryPath() {
  return resolve(process.env.ESA_RECOVERY_FILE || 'local-data/recovery.json')
}

export function readRecoveryList(): RecoveryList & { savedAt: string | null } {
  const path = recoveryPath()
  if (!existsSync(path)) return { items: [], removals: [], savedAt: null }
  const parsed = JSON.parse(readFileSync(path, 'utf8'))
  return {
    items: Array.isArray(parsed?.items) ? parsed.items : [],
    removals: Array.isArray(parsed?.removals) ? parsed.removals : [],
    savedAt: typeof parsed?.savedAt === 'string' ? parsed.savedAt : null,
  }
}

export class StaleRecoveryError extends Error {}

/**
 * Saves the list, but only if nobody else saved since `baseSavedAt` (the save time this browser
 * last saw; null when there was no file). Otherwise throws StaleRecoveryError so an older copy in
 * one browser can't wipe out another coordinator's newer removals. Synchronous from the check to
 * the write, so two requests can't both pass the check.
 */
export function writeRecoveryList(list: RecoveryList, baseSavedAt: string | null): string {
  const path = recoveryPath()
  const current = existsSync(path) ? readRecoveryList().savedAt : null
  if (current !== baseSavedAt) throw new StaleRecoveryError()
  let savedAt = new Date().toISOString()
  if (current && savedAt <= current) savedAt = new Date(Date.parse(current) + 1).toISOString()
  const text = JSON.stringify({ savedAt, items: list.items, removals: list.removals })
  mkdirSync(dirname(path), { recursive: true })
  // Write a temporary file and rename it over the old one, so a crash mid-write never leaves a
  // half-written list.
  const temp = `${path}.${process.pid}.tmp`
  writeFileSync(temp, text, { mode: 0o600 })
  renameSync(temp, path)
  return savedAt
}
