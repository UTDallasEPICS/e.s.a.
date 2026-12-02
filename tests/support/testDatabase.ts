import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const ROOT = resolve(import.meta.dirname, '../..')
export const TMP = join(ROOT, 'tests/.tmp')

/** Makes an empty database with the real migrations, always under tests/.tmp. */
export function createDatabase(name: string) {
  mkdirSync(TMP, { recursive: true })
  const file = join(TMP, `${name}.db`)
  for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(file + suffix, { force: true })
  const url = `file:${file}`
  execFileSync(join(ROOT, 'node_modules/.bin/prisma'), ['migrate', 'deploy'], {
    cwd: ROOT,
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  })
  return url
}

/** Every test that writes calls this first, so a wrong setting can't reach real data. */
export function assertTestDatabase() {
  if (!process.env.DATABASE_URL?.includes('/tests/.tmp/')) {
    throw new Error(`Refusing to run against ${process.env.DATABASE_URL}`)
  }
}
