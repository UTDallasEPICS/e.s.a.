/**
 * POST /api/team-formation/versions/restore
 * Puts a saved version back on the board. Unless saveFirst is false, the board
 * is saved as a version first, so going back doesn't lose unsaved changes.
 * Body: { id: string, saveFirst?: boolean }
 */

import teamVersionService from '#server/services/teamVersionService'

export default defineEventHandler(async (event) => {
  const { id, saveFirst = true } = await readBody<{ id: string; saveFirst?: boolean }>(event)
  if (!id) {
    throw createError({ statusCode: 400, message: 'id is required.' })
  }
  try {
    await teamVersionService.restoreVersion(id, saveFirst !== false)
  } catch (e: any) {
    if (e?.message === 'Version not found.') throw createError({ statusCode: 404, message: e.message })
    throw e
  }
  return { ok: true }
})
