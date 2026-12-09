import { z } from 'zod'
export const projectDescriptionsSchema = z
  .object({
    projects: z
      .array(
        z.object({
          projectId: z.string().min(1),
          description: z.string().trim().min(1).max(20000),
          // Omitted for spreadsheet imports; PDF imports preserve explicit requested skills too.
          skills: z.string().trim().max(10000).optional(),
        })
      )
      .min(1)
      .max(1000),
  })
  .superRefine(({ projects }, ctx) => {
    if (new Set(projects.map((p) => p.projectId)).size !== projects.length)
      ctx.addIssue({ code: 'custom', message: 'Each project can appear only once.' })
  })
