/**
 * GET /api/team-formation/versions/:id
 * Where a saved version had each student: { [studentId]: teamId }.
 */

import teamVersionService from '#server/services/teamVersionService'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  const placements = id ? await teamVersionService.getPlacements(id) : null
  if (!placements) throw createError({ statusCode: 404, message: 'Version not found.' })
  return placements
})
