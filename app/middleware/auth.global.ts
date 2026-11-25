import { authClient } from '../utils/auth-client'

export default defineNuxtRouteMiddleware(async (to) => {
  // The redesign is the Database page now; keep old links working.
  if (to.path === '/database-redesign') {
    return navigateTo({ path: '/database', query: to.query }, { replace: true })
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
