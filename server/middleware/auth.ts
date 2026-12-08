import { defineEventHandler, sendRedirect } from 'h3'
import {
  resolveSessionContext,
  rethrowSessionError,
  UnauthenticatedError,
} from '../session/sessionContext'

export default defineEventHandler(async (event) => {
  const publicRoutes = ['/login', '/api/auth/google', '/api/auth/guest', '/api/_auth']
  const isPublicRoute = publicRoutes.some(route => event.path === route || event.path.startsWith(route + '/'))
  const isPublicAsset = event.path.startsWith('/_nuxt/') || event.path.startsWith('/_ipx/') || event.path.includes('.')

  if (isPublicRoute || isPublicAsset) {
    return
  }

  try {
    await resolveSessionContext(event)
  } catch (error: unknown) {
    if (error instanceof UnauthenticatedError && !event.path.startsWith('/api/')) {
      return sendRedirect(event, '/login')
    }
    rethrowSessionError(error, 'Authentication failed')
  }
})
