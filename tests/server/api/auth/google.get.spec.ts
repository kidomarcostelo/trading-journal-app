import { describe, it, expect, vi, beforeEach } from 'vitest'

const { replaceUserSessionMock, sendRedirectMock } = vi.hoisted(() => {
  const replaceFn = vi.fn().mockResolvedValue({})
  const redirectFn = vi.fn((eventArg: unknown, url: string) => {
    void eventArg
    return { redirect: url }
  })
  vi.stubGlobal('defineOAuthGoogleEventHandler', (opts: any) => opts)
  vi.stubGlobal('replaceUserSession', replaceFn)
  vi.stubGlobal('useRuntimeConfig', vi.fn(() => ({
    demoMode: false,
    allowedEmail: '',
    googleSpreadsheetId: 'env-sheet-1',
    oauth: { google: { clientId: 'cid', clientSecret: 'csec' } },
  })))
  return { replaceUserSessionMock: replaceFn, sendRedirectMock: redirectFn }
})

vi.mock('h3', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    sendRedirect: sendRedirectMock,
  }
})

import handler from '../../../../server/api/auth/google.get'
import * as sessionContextMod from '../../../../server/session/sessionContext'
import { GOOGLE_OAUTH_SCOPES } from '../../../../server/session/sessionContext'

vi.mock('googleapis', () => {
  const driveMock = {
    files: {
      list: vi.fn().mockResolvedValue({ data: { files: [] } }),
      get: vi.fn(),
      create: vi.fn().mockResolvedValue({ data: { id: 'manifest-1' } }),
      update: vi.fn(),
    },
  }
  const sheetsMock = {
    spreadsheets: {
      get: vi.fn().mockResolvedValue({ data: { properties: { title: 'My Main Journal' } } }),
    },
  }
  return {
    google: {
      auth: {
        OAuth2: vi.fn().mockImplementation(() => ({
          setCredentials: vi.fn(),
        })),
      },
      drive: vi.fn(() => driveMock),
      sheets: vi.fn(() => sheetsMock),
    },
  }
})

describe('GET /api/auth/google', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('requests offline consent with spreadsheets, drive.file, and drive.appdata scopes', () => {
    const config = (handler as any).config
    expect(config.scope).toEqual(expect.arrayContaining([...GOOGLE_OAUTH_SCOPES]))
    expect(config.authorizationParams).toEqual({
      access_type: 'offline',
      prompt: 'consent',
    })
  })

  it('stores OAuth tokens in session.secure and bootstraps accessible GOOGLE_SPREADSHEET_ID for open Google users', async () => {
    await (handler as any).onSuccess({} as any, {
      user: { email: 'alice@gmail.com', name: 'Alice', picture: 'https://img/a.png' },
      tokens: {
        access_token: 'acc-tok',
        refresh_token: 'ref-tok',
        expires_in: 3600,
        scope: GOOGLE_OAUTH_SCOPES.join(' '),
      },
    })

    expect(replaceUserSessionMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        user: {
          email: 'alice@gmail.com',
          name: 'Alice',
          picture: 'https://img/a.png',
          isGuest: false,
        },
        secure: expect.objectContaining({
          googleAccessToken: 'acc-tok',
          googleRefreshToken: 'ref-tok',
          googleScope: GOOGLE_OAUTH_SCOPES.join(' '),
          activeSpreadsheetId: 'env-sheet-1',
        }),
      })
    )
    expect(sendRedirectMock).toHaveBeenCalledWith(expect.anything(), '/')
  })

  it('rejects disallowed email with 403 when ALLOWED_EMAIL is configured', async () => {
    vi.mocked(useRuntimeConfig).mockReturnValueOnce({
      allowedEmail: 'owner@example.com',
    } as any)

    await expect(
      (handler as any).onSuccess({} as any, {
        user: { email: 'blocked@gmail.com', name: 'Blocked' },
        tokens: { access_token: 'tok', expires_in: 3600 },
      })
    ).rejects.toMatchObject({ statusCode: 403 })
    expect(replaceUserSessionMock).not.toHaveBeenCalled()
    expect(sessionContextMod.isEmailAllowed('owner@example.com', 'owner@example.com')).toBe(true)
  })

  it('stores empty granted scope when Google token exchange omits scope so incomplete permissions require re-auth', async () => {
    await (handler as any).onSuccess({} as any, {
      user: { email: 'alice@gmail.com', name: 'Alice' },
      tokens: {
        access_token: 'acc-tok',
        expires_in: 3600,
      },
    })

    expect(replaceUserSessionMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        secure: expect.objectContaining({
          googleScope: '',
        }),
      })
    )
  })
})
