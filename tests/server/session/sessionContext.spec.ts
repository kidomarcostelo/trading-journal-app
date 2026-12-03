import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { H3Event } from 'h3'
import {
  createSessionContextResolver,
  GOOGLE_OAUTH_SCOPES,
  ForbiddenSessionError,
  ReauthRequiredError,
  UnauthenticatedError,
  rethrowSessionError,
} from '~/server/session/sessionContext'
import { InMemoryJournalManifestAdapter } from '~/server/session/journalManifest'

function makeEvent(): H3Event {
  return { context: {} } as unknown as H3Event
}

describe('SessionContext resolver', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-03T12:00:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('rejects unauthenticated requests and isolates guest/demo sessions to sandbox with Service Account auth', async () => {
    const getServiceSheetsClient = vi.fn().mockResolvedValue({ kind: 'service-sheets' })
    const resolver = createSessionContextResolver({
      getSession: async () => null,
      updateSecureSession: async () => {},
      getConfig: () => ({
        demoMode: false,
        demoSpreadsheetId: 'demo-sheet-1',
        googleSpreadsheetId: 'prod-sheet-1',
      }),
      getServiceSheetsClient,
      createOAuthClient: vi.fn(),
      createUserSheetsClient: vi.fn(),
      createUserManifestStore: vi.fn(),
      refreshAccessToken: vi.fn(),
    })

    await expect(resolver.resolve(makeEvent())).rejects.toThrow(UnauthenticatedError)

    const guestResolver = createSessionContextResolver({
      getSession: async () => ({
        user: { email: 'guest@portfolio.demo', name: 'Guest', isGuest: true },
      }),
      updateSecureSession: async () => {},
      getConfig: () => ({
        demoMode: false,
        demoSpreadsheetId: 'demo-sheet-1',
        googleSpreadsheetId: 'prod-sheet-1',
      }),
      getServiceSheetsClient,
      createOAuthClient: vi.fn(),
      createUserSheetsClient: vi.fn(),
      createUserManifestStore: vi.fn(),
      refreshAccessToken: vi.fn(),
    })

    const guestCtx = await guestResolver.resolve(makeEvent())
    expect(guestCtx.mode).toBe('guest')
    expect(guestCtx.canPersist).toBe(false)
    expect(guestCtx.canUploadMedia).toBe(false)
    expect(guestCtx.activeSpreadsheetId).toBe('demo-sheet-1')
    expect(await guestCtx.getGoogleSheetsClient()).toEqual({ kind: 'service-sheets' })
    await expect(guestCtx.getGoogleAuthClient()).rejects.toThrow(ForbiddenSessionError)
  })

  it('allows any Google user when ALLOWED_EMAIL is unset and enforces case-insensitive allowlist when set', async () => {
    const validSecure = {
      googleAccessToken: 'acc-1',
      googleRefreshToken: 'ref-1',
      googleTokenExpiresAt: Date.now() + 3600_000,
      googleScope: GOOGLE_OAUTH_SCOPES.join(' '),
      activeSpreadsheetId: 'user-sheet-1',
    }

    const openResolver = createSessionContextResolver({
      getSession: async () => ({
        user: { email: 'random.trader@gmail.com', name: 'Random' },
        secure: validSecure,
      }),
      updateSecureSession: async () => {},
      getConfig: () => ({ demoMode: false, allowedEmail: '' }),
      getServiceSheetsClient: vi.fn(),
      createOAuthClient: (creds) => creds,
      createUserSheetsClient: (auth) => ({ auth } as any),
      createUserManifestStore: vi.fn(),
      refreshAccessToken: vi.fn(),
    })

    const openCtx = await openResolver.resolve(makeEvent())
    expect(openCtx.mode).toBe('user')
    expect(openCtx.canPersist).toBe(true)
    expect(openCtx.activeSpreadsheetId).toBe('user-sheet-1')

    const gatedAllowResolver = createSessionContextResolver({
      getSession: async () => ({
        user: { email: 'Owner@Example.com' },
        secure: validSecure,
      }),
      updateSecureSession: async () => {},
      getConfig: () => ({ allowedEmail: 'other@test.com, owner@example.com ' }),
      getServiceSheetsClient: vi.fn(),
      createOAuthClient: (creds) => creds,
      createUserSheetsClient: (auth) => ({ auth } as any),
      createUserManifestStore: vi.fn(),
      refreshAccessToken: vi.fn(),
    })
    expect((await gatedAllowResolver.resolve(makeEvent())).user?.email).toBe('Owner@Example.com')

    const gatedBlockResolver = createSessionContextResolver({
      getSession: async () => ({
        user: { email: 'intruder@gmail.com' },
        secure: validSecure,
      }),
      updateSecureSession: async () => {},
      getConfig: () => ({ allowedEmail: 'owner@example.com' }),
      getServiceSheetsClient: vi.fn(),
      createOAuthClient: (creds) => creds,
      createUserSheetsClient: (auth) => ({ auth } as any),
      createUserManifestStore: vi.fn(),
      refreshAccessToken: vi.fn(),
    })
    await expect(gatedBlockResolver.resolve(makeEvent())).rejects.toThrow(ForbiddenSessionError)
  })

  it('refreshes expired access tokens into session.secure once per request and surfaces 401 when revoked or missing scopes', async () => {
    const updateSecureSession = vi.fn().mockResolvedValue(undefined)
    const refreshAccessToken = vi.fn().mockResolvedValue({
      accessToken: 'new-access-token',
      expiresAt: Date.now() + 7200_000,
    })

    const resolver = createSessionContextResolver({
      getSession: async () => ({
        user: { email: 'trader@gmail.com' },
        secure: {
          googleAccessToken: 'stale-token',
          googleRefreshToken: 'refresh-xyz',
          googleTokenExpiresAt: Date.now() + 10_000, // Within 60s refresh buffer
          googleScope: GOOGLE_OAUTH_SCOPES.join(' '),
          activeSpreadsheetId: 'sheet-99',
        },
      }),
      updateSecureSession,
      getConfig: () => ({}),
      getServiceSheetsClient: vi.fn(),
      createOAuthClient: (creds) => creds,
      createUserSheetsClient: (auth) => ({ auth } as any),
      createUserManifestStore: vi.fn(),
      refreshAccessToken,
    })

    const sharedEvent = makeEvent()
    const ctx1 = await resolver.resolve(sharedEvent)
    const ctx2 = await resolver.resolve(sharedEvent)
    expect(ctx1).toBe(ctx2)

    const [authA, authB] = await Promise.all([ctx1.getGoogleAuthClient(), ctx2.getGoogleAuthClient()])
    expect(authA).toMatchObject({ accessToken: 'new-access-token' })
    expect(authB).toMatchObject({ accessToken: 'new-access-token' })
    expect(refreshAccessToken).toHaveBeenCalledTimes(1)
    expect(updateSecureSession).toHaveBeenCalledWith(
      sharedEvent,
      expect.objectContaining({
        googleAccessToken: 'new-access-token',
        googleRefreshToken: 'refresh-xyz',
      })
    )

    // Missing required scope -> needsReauth & 401
    const missingScopeResolver = createSessionContextResolver({
      getSession: async () => ({
        user: { email: 'trader@gmail.com' },
        secure: {
          googleAccessToken: 'tok',
          googleRefreshToken: 'ref',
          googleTokenExpiresAt: Date.now() + 3600_000,
          googleScope: 'openid email profile https://www.googleapis.com/auth/spreadsheets',
        },
      }),
      updateSecureSession: async () => {},
      getConfig: () => ({}),
      getServiceSheetsClient: vi.fn(),
      createOAuthClient: (creds) => creds,
      createUserSheetsClient: vi.fn(),
      createUserManifestStore: vi.fn(),
      refreshAccessToken: vi.fn(),
    })
    const incompleteCtx = await missingScopeResolver.resolve(makeEvent())
    expect(incompleteCtx.needsReauth).toBe(true)
    await expect(incompleteCtx.getGoogleAuthClient()).rejects.toThrow(ReauthRequiredError)

    // Expired with missing or revoked refresh token -> needsReauth & 401
    const expiredNoRefreshResolver = createSessionContextResolver({
      getSession: async () => ({
        user: { email: 'trader@gmail.com' },
        secure: {
          googleAccessToken: 'tok',
          googleTokenExpiresAt: Date.now() - 1000,
          googleScope: GOOGLE_OAUTH_SCOPES.join(' '),
        },
      }),
      updateSecureSession: async () => {},
      getConfig: () => ({}),
      getServiceSheetsClient: vi.fn(),
      createOAuthClient: (creds) => creds,
      createUserSheetsClient: vi.fn(),
      createUserManifestStore: vi.fn(),
      refreshAccessToken: vi.fn(),
    })
    const expiredCtx = await expiredNoRefreshResolver.resolve(makeEvent())
    expect(expiredCtx.needsReauth).toBe(true)
    await expect(expiredCtx.getGoogleAuthClient()).rejects.toThrow(ReauthRequiredError)

    const revokedResolver = createSessionContextResolver({
      getSession: async () => ({
        user: { email: 'trader@gmail.com' },
        secure: {
          googleAccessToken: 'tok',
          googleRefreshToken: 'revoked',
          googleTokenExpiresAt: Date.now() - 1000,
          googleScope: GOOGLE_OAUTH_SCOPES.join(' '),
        },
      }),
      updateSecureSession: async () => {},
      getConfig: () => ({}),
      getServiceSheetsClient: vi.fn(),
      createOAuthClient: (creds) => creds,
      createUserSheetsClient: vi.fn(),
      createUserManifestStore: vi.fn(),
      refreshAccessToken: async () => {
        throw new Error('invalid_grant')
      },
    })
    const revokedCtx = await revokedResolver.resolve(makeEvent())
    await expect(revokedCtx.getGoogleAuthClient()).rejects.toThrow(ReauthRequiredError)
  })

  it('caches activeSpreadsheetId in session.secure and lazily bootstraps from Drive manifest when unset', async () => {
    const adapter = new InMemoryJournalManifestAdapter(null)
    const manifestStore = (await import('~/server/session/journalManifest')).createJournalManifestStore(adapter)
    const updateSecureSession = vi.fn().mockResolvedValue(undefined)

    const resolver = createSessionContextResolver({
      getSession: async () => ({
        user: { email: 'trader@gmail.com' },
        secure: {
          googleAccessToken: 'tok',
          googleRefreshToken: 'ref',
          googleTokenExpiresAt: Date.now() + 3600_000,
          googleScope: GOOGLE_OAUTH_SCOPES.join(' '),
        },
      }),
      updateSecureSession,
      getConfig: () => ({ googleSpreadsheetId: 'env-sheet-1' }),
      getServiceSheetsClient: vi.fn(),
      createOAuthClient: (creds) => creds,
      createUserSheetsClient: () =>
        ({
          spreadsheets: {
            get: async ({ spreadsheetId }: any) => ({
              data: { properties: { title: `Title for ${spreadsheetId}` } },
            }),
          },
        }) as any,
      createUserManifestStore: () => manifestStore,
      refreshAccessToken: vi.fn(),
    })

    const ctx = await resolver.resolve(makeEvent())
    const activeId = await ctx.resolveActiveSpreadsheetId()
    expect(activeId).toBe('env-sheet-1')
    expect(updateSecureSession).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ activeSpreadsheetId: 'env-sheet-1' })
    )
    expect((await manifestStore.getManifest()).journals[0]).toMatchObject({
      id: 'env-sheet-1',
      title: 'Title for env-sheet-1',
    })
  })

  it('updates needsReauth and canPersist when refresh fails mid-request and maps upstream 401 Google errors', async () => {
    const resolver = createSessionContextResolver({
      getSession: async () => ({
        user: { email: 'trader@gmail.com' },
        secure: {
          googleAccessToken: 'expired-tok',
          googleRefreshToken: 'revoked-ref',
          googleTokenExpiresAt: Date.now() - 5000,
          googleScope: GOOGLE_OAUTH_SCOPES.join(' '),
        },
      }),
      updateSecureSession: async () => {},
      getConfig: () => ({}),
      getServiceSheetsClient: vi.fn(),
      createOAuthClient: (creds) => creds,
      createUserSheetsClient: vi.fn(),
      createUserManifestStore: vi.fn(),
      refreshAccessToken: async () => {
        throw new Error('invalid_grant')
      },
    })

    const ctx = await resolver.resolve(makeEvent())
    await expect(ctx.resolveActiveSpreadsheetId()).rejects.toThrow(ReauthRequiredError)
    expect(ctx.needsReauth).toBe(true)
    expect(ctx.canPersist).toBe(false)
    expect(ctx.toClientContext()).toMatchObject({
      needsReauth: true,
      canPersist: false,
      canUploadMedia: false,
    })

    const gaxios401 = Object.assign(new Error('Invalid Credentials'), { response: { status: 401 } })
    expect(() => rethrowSessionError(gaxios401, 'Upstream fail')).toThrow(/re-authenticate/i)
  })
})
