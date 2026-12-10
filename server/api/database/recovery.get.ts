import { readRecoveryList } from '#server/utils/recoveryList'

// The Database page's Recovery list. server/middleware/authMiddleware.ts already turns away anyone
// not signed in, or not yet activated, before this runs.
export default defineEventHandler((event) => {
  setHeader(event, 'Cache-Control', 'private, no-store')
  try {
    return readRecoveryList()
  } catch {
    throw createError({ statusCode: 500, statusMessage: 'The Recovery list could not be read' })
  }
})
