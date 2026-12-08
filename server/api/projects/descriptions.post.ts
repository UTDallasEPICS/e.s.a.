/** Bulk description updates only. Does not create projects or run model scoring. */
import { prisma } from '#server/utils/prisma'
import { parseBody } from '#server/utils/schemas'
import { projectDescriptionsSchema } from '#server/utils/descriptionImport'

export default defineEventHandler(async (event) => {
  const { projects } = await parseBody(event, projectDescriptionsSchema)
  // Every update succeeds or the transaction rolls back, including unknown IDs.
  try {
    await prisma.$transaction(
      projects.map(({ projectId, description, skills }) =>
        prisma.project.update({
          where: { id: projectId },
          data: { description, ...(skills !== undefined ? { skills } : {}) },
        })
      )
    )
  } catch (error: any) {
    if (error?.code === 'P2025')
      throw createError({
        statusCode: 400,
        message:
          'A project no longer exists. Refresh the project list and preview the import again. Nothing was saved.',
      })
    throw error
  }
  return { updated: projects.length }
})
