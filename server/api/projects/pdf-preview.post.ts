import { extractProjectPdf } from '#server/services/projectPdfService'

/** Authenticated preview only. Saving uses the existing transactional descriptions endpoint. */
export default defineEventHandler(async (event) => {
  if (Number(getHeader(event, 'content-length')) > 12_000_000)
    throw createError({ statusCode: 413, message: 'Choose a PDF smaller than 10 MB.' })
  const parts = await readMultipartFormData(event)
  const files = parts?.filter((part) => part.filename) ?? []
  if (files.length !== 1 || !files[0]?.filename?.toLowerCase().endsWith('.pdf'))
    throw createError({ statusCode: 400, message: 'Upload one PDF file.' })
  const data = files[0].data
  if (data.length > 10_000_000)
    throw createError({ statusCode: 413, message: 'Choose a PDF smaller than 10 MB.' })
  try {
    return await extractProjectPdf(data)
  } catch (error: any) {
    throw createError({ statusCode: 422, message: error.message || 'Could not read this PDF.' })
  }
})
