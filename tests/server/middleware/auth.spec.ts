import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  ForbiddenSessionError,
  UnauthenticatedError,
  resolveSessionContext,
} from '../../../server/session/sessionContext'

const { sendRedirectMock } = vi.hoisted(() => {
  const redirectMock = vi.fn((eventArg: unknown, path: string) => {
    void eventArg
    return { redirectedTo: path }
  })
  vi.stubGlobal('defineEventHandler', (fn: any) => fn)
  return { sendRedirectMock: redirectMock }
})

vi.mock('h3', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    defineEventHandler: (fn: any) => fn,
    sendRedirect: sendRedirectMock,
  }
})

vi.mock('../../../server/session/sessionContext', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    resolveSessionContext: vi.fn(),
  }
})

import authMiddleware from '../../../server/middleware/auth'

describe('server auth middleware', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('skips public routes including /login, /api/auth/*, and /api/_auth/*', async () => {
    for (const path of ['/login', '/api/auth/google', '/api/auth/guest', '/api/_auth/session']) {
      await authMiddleware({ path } as any)
    }
    expect(resolveSessionContext).not.toHaveBeenCalled()
  })

  it('redirects unauthenticated page requests to /login and throws 401 on API requests', async () => {
    vi.mocked(resolveSessionContext).mockRejectedValue(new UnauthenticatedError())

    const pageRes = await authMiddleware({ path: '/dashboard' } as any)
    expect(pageRes).toEqual({ redirectedTo: '/login' })

    await expect(authMiddleware({ path: '/api/trades' } as any)).rejects.toMatchObject({ statusCode: 401 })
  })

  it('maps ForbiddenSessionError from ALLOWED_EMAIL gate to 403 and allows resolved sessions through', async () => {
    vi.mocked(resolveSessionContext).mockRejectedValueOnce(new ForbiddenSessionError())
    await expect(authMiddleware({ path: '/dashboard' } as any)).rejects.toMatchObject({ statusCode: 403 })

    vi.mocked(resolveSessionContext).mockResolvedValueOnce({ mode: 'user' } as any)
    await expect(authMiddleware({ path: '/dashboard' } as any)).resolves.toBeUndefined()
  })
})
