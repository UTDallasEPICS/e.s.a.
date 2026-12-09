/** Provider availability, without exposing credentials. */
import { geminiModel, JEV_MODEL, resolveProvider } from '#server/services/skillFitService'

export default defineEventHandler(() => ({
  liveScoringDisabled: process.env.SKILL_SCORING_OFFLINE === 'true',
  jevAvailable: process.env.SKILL_SCORING_OFFLINE !== 'true' && !!process.env.OPENROUTER_API_KEY,
  geminiAvailable: process.env.SKILL_SCORING_OFFLINE !== 'true' && !!process.env.GEMINI_API_KEY,
  defaultProvider: resolveProvider(),
  model: geminiModel(),
  jevModel: JEV_MODEL,
}))
