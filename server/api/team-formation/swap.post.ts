/**
 * POST /api/team-formation/swap
 * Trades two students between their teams, both or neither. Each keeps their own lock.
 * Body: { a: { studentId, teamId }, b: { studentId, teamId } } — the team each is on now.
 */

import teamSwapService, { SwapError } from '#server/services/teamSwapService'
import type { SwapSide } from '#server/services/teamSwapService'

export default defineEventHandler(async (event) => {
  const body = await readBody<{ a?: SwapSide; b?: SwapSide } | undefined>(event)
  const valid = (side?: SwapSide): side is SwapSide =>
    typeof side?.studentId === 'string' && typeof side?.teamId === 'string'
  if (!valid(body?.a) || !valid(body?.b)) {
    throw createError({ statusCode: 400, message: 'Two students and their teams are required.' })
  }
  try {
    await teamSwapService.swapStudents(body.a, body.b)
  } catch (e) {
    if (e instanceof SwapError) throw createError({ statusCode: 409, message: e.message })
    throw e
  }
  return { ok: true }
})
