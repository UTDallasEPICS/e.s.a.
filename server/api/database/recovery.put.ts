import { recoveryListProblem } from '#shared/recoveryList'
import {
  MAX_RECOVERY_BYTES,
  StaleRecoveryError,
  writeRecoveryList,
} from '#server/utils/recoveryList'

// Saves the whole Recovery list plus the save time the browser started from (baseSavedAt). If
// someone else saved in between, answers 409 instead of overwriting their changes.
export default defineEventHandler(async (event) => {
  const length = Number(getRequestHeader(event, 'content-length') ?? 0)
  if (length > MAX_RECOVERY_BYTES) {
    throw createError({ statusCode: 413, statusMessage: 'The Recovery list is too large' })
  }
  const body = await readBody(event)
  const problem = recoveryListProblem(body?.list)
  if (problem) throw createError({ statusCode: 400, statusMessage: problem })
  const baseSavedAt = body?.baseSavedAt ?? null
  if (baseSavedAt !== null && typeof baseSavedAt !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'baseSavedAt must be a string or null' })
  }
  if (JSON.stringify(body.list).length > MAX_RECOVERY_BYTES) {
    throw createError({ statusCode: 413, statusMessage: 'The Recovery list is too large' })
  }
  try {
    return { savedAt: writeRecoveryList(body.list, baseSavedAt) }
  } catch (e) {
    if (e instanceof StaleRecoveryError) {
      throw createError({ statusCode: 409, statusMessage: 'Someone else changed Recovery first' })
    }
    throw createError({ statusCode: 500, statusMessage: 'The Recovery list could not be saved' })
  }
})
