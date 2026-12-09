// The Database page's Recovery list (Settings → Recovery): students and projects someone removed,
// and team removals with their notes. Saved on the server so every signed-in coordinator sees the
// same list; the browser (app/components/contentStore.ts) and the server
// (server/api/database/recovery.put.ts) both check the shape here.

export type RecoveryList = { items: Record<string, unknown>[]; removals: Record<string, unknown>[] }

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Why `list` is not a valid Recovery list, or null when it is. */
export function recoveryListProblem(list: unknown): string | null {
  if (!isObject(list)) return 'Expected { items, removals }'
  const { items, removals } = list
  if (!Array.isArray(items) || !Array.isArray(removals)) return 'items and removals must be lists'
  for (const item of items) {
    if (
      !isObject(item) ||
      typeof item.key !== 'string' ||
      !['student', 'project'].includes(item.type as string) ||
      !isObject(item.record) ||
      typeof item.record.id !== 'string'
    )
      return 'Each Recovery item needs a key, a type (student or project) and a record with an id'
  }
  if (!removals.every(isObject)) return 'Each team removal must be a record'
  return null
}
