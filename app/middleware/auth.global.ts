import { authClient } from '../utils/auth-client'

// Short links from the redesign and its AI answers (e.g. /student-information?student=…) open
// the matching tab of the Database page, keeping the query that picks the record.
const DATABASE_LINKS: Record<string, string | undefined> = {
  '/database-redesign': undefined,
  '/dashboard': undefined,
  '/student-information': 'students',
  '/students': 'students',
  '/student': 'students',
  '/project-details': 'projects',
  '/projects': 'projects',
  '/project': 'projects',
  '/partners': 'partners',
  '/demographics-insights': 'insights',
  '/insights': 'insights',
  '/insight': 'insights',
  '/intake': 'intake',
  '/settings': 'settings',
}

export default defineNuxtRouteMiddleware(async (to) => {
  const path = to.path.replace(/\/$/, '')
  if (path in DATABASE_LINKS) {
    const section = DATABASE_LINKS[path]
    return navigateTo(
      { path: '/database', query: section ? { ...to.query, section } : to.query },
      { replace: true }
    )
  }
  const { data: session } = await authClient.useSession(useFetch)

  if (session.value) {
    if (to.path === '/auth') {
      return navigateTo('/')
    }
    if (!session.value.user.active) {
      if (to.path !== '/inactive') {
        return navigateTo('/inactive')
      }
      return
    }
    if (to.path === '/inactive') {
      return navigateTo('/')
    }
    if (to.path === '/users' && session.value.user.role !== 'ADMIN') {
      return createError({ statusCode: 403, statusMessage: 'Admins only' })
    }
  } else {
    if (to.path !== '/auth') {
      return navigateTo('/auth')
    }
  }
})
