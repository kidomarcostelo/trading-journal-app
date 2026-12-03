import { createError, type H3Event } from 'h3'
import { google } from 'googleapis'
import type { ClientSessionContext, JournalManifest, SessionMode, SessionUserProfile } from '~/types'
import type { SheetsClient } from '../repositories/googleSheetsTradeAdapter'
import type { DriveMediaClient } from '../media/driveMediaStore'
import { getSheetsClient } from '../utils/googleSheets'
import {
  createJournalManifestStore,
  DriveAppDataManifestAdapter,
  JournalNotFoundError,
  type JournalManifestStore,
} from './journalManifest'

export const GOOGLE_OAUTH_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.appdata',
] as const

export const REQUIRED_GOOGLE_API_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.appdata',
] as const

export const GUEST_EMAIL = 'guest@portfolio.demo'
const TOKEN_REFRESH_BUFFER_MS = 60_000

/** Error raised when a request has no authenticated session. */
export class UnauthenticatedError extends Error {
  readonly statusCode = 401

  constructor(message = 'Unauthorized - Please Login') {
    super(message)
    this.name = 'UnauthenticatedError'
  }
}

/** Error raised when Google OAuth tokens are missing, revoked, or lack required scopes. */
export class ReauthRequiredError extends Error {
  readonly statusCode = 401

  constructor(message = 'Google session expired or permissions are incomplete. Please re-authenticate.') {
    super(message)
    this.name = 'ReauthRequiredError'
  }
}

/** Error raised when an authenticated user is not permitted to perform an action. */
export class ForbiddenSessionError extends Error {
  readonly statusCode = 403

  constructor(message = 'Forbidden - Access Denied') {
    super(message)
    this.name = 'ForbiddenSessionError'
  }
}

/** Error raised when a write operation is attempted without an active Journal connected. */
export class NoActiveJournalError extends Error {
  readonly statusCode = 400

  constructor(message = 'No active Journal selected. Please connect or create a Journal in Settings.') {
    super(message)
    this.name = 'NoActiveJournalError'
  }
}

export interface SessionSecurePayload {
  googleAccessToken?: string
  googleRefreshToken?: string
  googleTokenExpiresAt?: number
  googleScope?: string
  activeSpreadsheetId?: string | null
}

export interface SessionRecord {
  user?: {
    email?: string
    name?: string
    picture?: string
    isGuest?: boolean
  }
  secure?: SessionSecurePayload
  [key: string]: unknown
}

export interface SessionRuntimeConfig {
  demoMode?: boolean
  demoSpreadsheetId?: string
  googleSpreadsheetId?: string
  allowedEmail?: string
  oauth?: {
    google?: {
      clientId?: string
      clientSecret?: string
    }
  }
}

export interface RefreshedGoogleTokens {
  accessToken: string
  refreshToken?: string
  expiresAt: number
}

export interface OAuthClientCredentials {
  accessToken: string
  refreshToken?: string
  expiresAt?: number
}

export interface SessionContext {
  readonly mode: SessionMode
  readonly user: SessionUserProfile | null
  activeSpreadsheetId: string | null
  readonly canPersist: boolean
  readonly canUploadMedia: boolean
  readonly needsReauth: boolean
  toClientContext(): ClientSessionContext
  getGoogleAuthClient(): Promise<unknown>
  getGoogleSheetsClient(): Promise<SheetsClient>
  getGoogleDriveClient?(): Promise<DriveMediaClient>
  getJournalManifestStore(): Promise<JournalManifestStore>
  resolveActiveSpreadsheetId(): Promise<string | null>
  setActiveSpreadsheetId(nextId: string | null): Promise<void>
}

export interface SessionContextDependencies<TAuthClient = unknown> {
  getSession(event: H3Event): Promise<SessionRecord | null>
  updateSecureSession(event: H3Event, securePatch: SessionSecurePayload): Promise<void>
  getConfig(event: H3Event): SessionRuntimeConfig
  getServiceSheetsClient(): Promise<SheetsClient>
  createOAuthClient(creds: OAuthClientCredentials, config: SessionRuntimeConfig): TAuthClient
  createUserSheetsClient(auth: TAuthClient): SheetsClient
  createUserDriveClient?(auth: TAuthClient): DriveMediaClient
  createUserManifestStore(auth: TAuthClient): JournalManifestStore
  refreshAccessToken(refreshToken: string, config: SessionRuntimeConfig): Promise<RefreshedGoogleTokens>
  now?: () => number
}

export function parseAllowedEmails(allowedEmail?: string): string[] {
  if (!allowedEmail) return []
  return allowedEmail
    .split(',')
    .map(email => email.trim().toLowerCase())
    .filter(Boolean)
}

export function isEmailAllowed(email: string | undefined, allowedEmailConfig?: string): boolean {
  const allowlist = parseAllowedEmails(allowedEmailConfig)
  if (allowlist.length === 0) return true
  if (!email) return false
  return allowlist.includes(email.trim().toLowerCase())
}

export function hasRequiredGoogleScopes(scopeString?: string): boolean {
  if (!scopeString) return false
  const granted = new Set(scopeString.trim().split(/\s+/).filter(Boolean))
  return REQUIRED_GOOGLE_API_SCOPES.every(scope => granted.has(scope))
}

export function isGuestUser(user?: SessionRecord['user']): boolean {
  if (!user) return false
  return Boolean(user.isGuest || user.email?.toLowerCase() === GUEST_EMAIL)
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message)
  }
  return 'Unknown error'
}

export function getGoogleHttpStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined
  const record = error as { statusCode?: unknown; status?: unknown; code?: unknown; response?: { status?: unknown } }
  if (typeof record.statusCode === 'number') return record.statusCode
  if (typeof record.status === 'number') return record.status
  if (typeof record.code === 'number') return record.code
  if (record.response && typeof record.response.status === 'number') return record.response.status
  return undefined
}

function toUserProfile(rawUser: SessionRecord['user']): SessionUserProfile | null {
  if (!rawUser?.email) return null
  return {
    email: rawUser.email,
    name: rawUser.name,
    picture: rawUser.picture,
    isGuest: isGuestUser(rawUser),
  }
}

export async function checkSpreadsheetAccess(
  sheetsClient: SheetsClient,
  spreadsheetId: string
): Promise<{ accessible: boolean; title?: string }> {
  try {
    const res = await sheetsClient.spreadsheets.get({ spreadsheetId })
    const props = (res.data as { properties?: { title?: string | null } }).properties
    return {
      accessible: true,
      title: props?.title || undefined,
    }
  } catch {
    return { accessible: false }
  }
}

export function createSessionContextResolver<TAuthClient = unknown>(
  deps: SessionContextDependencies<TAuthClient>
) {
  const eventCache = new WeakMap<object, Promise<SessionContext>>()
  const nowFn = deps.now ?? (() => Date.now())

  async function resolveUncached(event: H3Event): Promise<SessionContext> {
    const config = deps.getConfig(event)
    const session = await deps.getSession(event)

    if (!session?.user) {
      throw new UnauthenticatedError()
    }

    const userProfile = toUserProfile(session.user)
    const demoSheetId = config.demoSpreadsheetId?.trim() || null

    if (config.demoMode) {
      return createSandboxContext('demo', userProfile, demoSheetId, deps)
    }

    if (isGuestUser(session.user)) {
      return createSandboxContext('guest', userProfile, demoSheetId, deps)
    }

    if (!isEmailAllowed(session.user.email, config.allowedEmail)) {
      throw new ForbiddenSessionError('Forbidden - Access Denied')
    }

    const secure: SessionSecurePayload = { ...(session.secure || {}) }

    const isTokenExpired = (): boolean =>
      secure.googleTokenExpiresAt === undefined ||
      nowFn() >= secure.googleTokenExpiresAt - TOKEN_REFRESH_BUFFER_MS

    let runtimeNeedsReauth =
      !secure.googleAccessToken ||
      !hasRequiredGoogleScopes(secure.googleScope) ||
      (isTokenExpired() && !secure.googleRefreshToken)

    let cachedAuthPromise: Promise<TAuthClient> | null = null

    const ensureAuthClient = async (): Promise<TAuthClient> => {
      if (cachedAuthPromise) return cachedAuthPromise

      cachedAuthPromise = (async () => {
        if (!secure.googleAccessToken || !hasRequiredGoogleScopes(secure.googleScope)) {
          runtimeNeedsReauth = true
          throw new ReauthRequiredError()
        }

        if (isTokenExpired()) {
          if (!secure.googleRefreshToken) {
            runtimeNeedsReauth = true
            throw new ReauthRequiredError('Google session expired and no refresh token is available. Please re-authenticate.')
          }
          try {
            const refreshed = await deps.refreshAccessToken(secure.googleRefreshToken, config)
            secure.googleAccessToken = refreshed.accessToken
            secure.googleTokenExpiresAt = refreshed.expiresAt
            if (refreshed.refreshToken) {
              secure.googleRefreshToken = refreshed.refreshToken
            }
            await deps.updateSecureSession(event, { ...secure })
          } catch (refreshError) {
            cachedAuthPromise = null
            runtimeNeedsReauth = true
            if (refreshError instanceof ReauthRequiredError) {
              throw refreshError
            }
            throw new ReauthRequiredError('Google session revoked or expired. Please re-authenticate.')
          }
        }

        return deps.createOAuthClient(
          {
            accessToken: secure.googleAccessToken,
            refreshToken: secure.googleRefreshToken,
            expiresAt: secure.googleTokenExpiresAt,
          },
          config
        )
      })()

      return cachedAuthPromise
    }

    let currentActiveSpreadsheetId: string | null =
      secure.activeSpreadsheetId !== undefined ? secure.activeSpreadsheetId : null

    const ctx: SessionContext = {
      mode: 'user',
      user: userProfile,
      get activeSpreadsheetId() {
        return currentActiveSpreadsheetId
      },
      set activeSpreadsheetId(next: string | null) {
        currentActiveSpreadsheetId = next
      },
      get needsReauth() {
        return runtimeNeedsReauth
      },
      get canPersist() {
        return !runtimeNeedsReauth
      },
      get canUploadMedia() {
        return !runtimeNeedsReauth
      },

      toClientContext(): ClientSessionContext {
        return {
          mode: 'user',
          user: userProfile,
          activeSpreadsheetId: currentActiveSpreadsheetId,
          canPersist: !runtimeNeedsReauth,
          canUploadMedia: !runtimeNeedsReauth,
          needsReauth: runtimeNeedsReauth,
          needsJournalSetup: !runtimeNeedsReauth && !currentActiveSpreadsheetId,
        }
      },

      async getGoogleAuthClient(): Promise<TAuthClient> {
        return ensureAuthClient()
      },

      async getGoogleSheetsClient(): Promise<SheetsClient> {
        const auth = await ensureAuthClient()
        return deps.createUserSheetsClient(auth)
      },

      async getGoogleDriveClient(): Promise<DriveMediaClient> {
        if (!deps.createUserDriveClient) {
          throw new Error('Google Drive client factory is not configured.')
        }
        const auth = await ensureAuthClient()
        return deps.createUserDriveClient(auth)
      },

      async getJournalManifestStore(): Promise<JournalManifestStore> {
        const auth = await ensureAuthClient()
        return deps.createUserManifestStore(auth)
      },

      async resolveActiveSpreadsheetId(): Promise<string | null> {
        if (secure.activeSpreadsheetId !== undefined) {
          currentActiveSpreadsheetId = secure.activeSpreadsheetId
          return secure.activeSpreadsheetId
        }
        const manifest = await bootstrapUserManifest(
          await ctx.getJournalManifestStore(),
          await ctx.getGoogleSheetsClient(),
          config.googleSpreadsheetId
        )
        secure.activeSpreadsheetId = manifest.activeJournalId
        currentActiveSpreadsheetId = manifest.activeJournalId
        await deps.updateSecureSession(event, { ...secure })
        return manifest.activeJournalId
      },

      async setActiveSpreadsheetId(nextId: string | null): Promise<void> {
        secure.activeSpreadsheetId = nextId
        currentActiveSpreadsheetId = nextId
        await deps.updateSecureSession(event, { ...secure })
      },
    }

    return ctx
  }

  return {
    resolve(event: H3Event): Promise<SessionContext> {
      const existing = eventCache.get(event)
      if (existing) return existing
      const promise = resolveUncached(event).catch(err => {
        eventCache.delete(event)
        throw err
      })
      eventCache.set(event, promise)
      return promise
    },
    invalidate(event: H3Event): void {
      eventCache.delete(event)
    },
  }
}

export async function bootstrapUserManifest(
  manifestStore: JournalManifestStore,
  sheetsClient: SheetsClient,
  candidateSpreadsheetId?: string
): Promise<JournalManifest> {
  return manifestStore.ensureBootstrapped({
    candidateSpreadsheetId,
    checkAccess: id => checkSpreadsheetAccess(sheetsClient, id),
  })
}

function createSandboxContext<TAuthClient>(
  mode: 'demo' | 'guest',
  user: SessionUserProfile | null,
  demoSpreadsheetId: string | null,
  deps: SessionContextDependencies<TAuthClient>
): SessionContext {
  return {
    mode,
    user,
    activeSpreadsheetId: demoSpreadsheetId,
    canPersist: false,
    canUploadMedia: false,
    needsReauth: false,

    toClientContext(): ClientSessionContext {
      return {
        mode,
        user,
        activeSpreadsheetId: demoSpreadsheetId,
        canPersist: false,
        canUploadMedia: false,
        needsReauth: false,
        needsJournalSetup: false,
      }
    },

    async getGoogleAuthClient(): Promise<never> {
      throw new ForbiddenSessionError('User OAuth credentials are unavailable in demo or guest mode.')
    },

    async getGoogleSheetsClient(): Promise<SheetsClient> {
      return deps.getServiceSheetsClient()
    },

    async getGoogleDriveClient(): Promise<never> {
      throw new ForbiddenSessionError('Google Drive media access is unavailable in demo or guest mode.')
    },

    async getJournalManifestStore(): Promise<never> {
      throw new ForbiddenSessionError('Journal manifests are unavailable in demo or guest mode.')
    },

    async resolveActiveSpreadsheetId(): Promise<string | null> {
      return demoSpreadsheetId
    },

    async setActiveSpreadsheetId(): Promise<never> {
      throw new ForbiddenSessionError('Cannot switch Journals in demo or guest mode.')
    },
  }
}

function getGoogleOAuthCredentials(config: SessionRuntimeConfig) {
  return {
    clientId: config.oauth?.google?.clientId || process.env.NUXT_OAUTH_GOOGLE_CLIENT_ID || '',
    clientSecret: config.oauth?.google?.clientSecret || process.env.NUXT_OAUTH_GOOGLE_CLIENT_SECRET || '',
  }
}

export function buildOAuth2Client(creds: OAuthClientCredentials, config: SessionRuntimeConfig) {
  const { clientId, clientSecret } = getGoogleOAuthCredentials(config)
  const oauth2Client = new google.auth.OAuth2(clientId, clientSecret)
  oauth2Client.setCredentials({
    access_token: creds.accessToken,
    refresh_token: creds.refreshToken,
    expiry_date: creds.expiresAt,
  })
  return oauth2Client
}

export async function bootstrapSessionManifestFromTokens(
  creds: OAuthClientCredentials,
  config: SessionRuntimeConfig
): Promise<string | null> {
  const auth = buildOAuth2Client(creds, config)
  const drive = google.drive({ version: 'v3', auth })
  const sheets = google.sheets({ version: 'v4', auth })
  const manifestStore = createJournalManifestStore(new DriveAppDataManifestAdapter(drive))
  const manifest = await bootstrapUserManifest(manifestStore, sheets, config.googleSpreadsheetId)
  return manifest.activeJournalId
}

async function defaultUpdateSecureSession(event: H3Event, securePatch: SessionSecurePayload): Promise<void> {
  if (typeof getUserSession !== 'function' || typeof replaceUserSession !== 'function') return
  const current = await getUserSession(event)
  await replaceUserSession(event, {
    ...current,
    secure: {
      ...(current?.secure || {}),
      ...securePatch,
    },
  })
}

type OAuth2ClientInstance = InstanceType<typeof google.auth.OAuth2>

const defaultResolver = createSessionContextResolver<OAuth2ClientInstance>({
  async getSession(event: H3Event): Promise<SessionRecord | null> {
    if (typeof getUserSession !== 'function') return null
    return (await getUserSession(event)) as SessionRecord
  },
  updateSecureSession: defaultUpdateSecureSession,
  getConfig(event: H3Event): SessionRuntimeConfig {
    if (typeof useRuntimeConfig !== 'function') return {}
    return useRuntimeConfig(event) as SessionRuntimeConfig
  },
  getServiceSheetsClient: () => getSheetsClient(),
  createOAuthClient: buildOAuth2Client,
  createUserSheetsClient(auth) {
    return google.sheets({ version: 'v4', auth })
  },
  createUserDriveClient(auth) {
    return google.drive({ version: 'v3', auth }) as unknown as DriveMediaClient
  },
  createUserManifestStore(auth) {
    return createJournalManifestStore(new DriveAppDataManifestAdapter(google.drive({ version: 'v3', auth })))
  },
  async refreshAccessToken(refreshToken: string, config: SessionRuntimeConfig): Promise<RefreshedGoogleTokens> {
    const oauth2Client = buildOAuth2Client({ accessToken: '', refreshToken }, config)
    const { credentials } = await oauth2Client.refreshAccessToken()
    if (!credentials.access_token) {
      throw new ReauthRequiredError('Failed to refresh Google access token.')
    }
    return {
      accessToken: credentials.access_token,
      refreshToken: credentials.refresh_token || undefined,
      expiresAt: credentials.expiry_date || Date.now() + 3600_000,
    }
  },
})

export async function resolveSessionContext(event: H3Event): Promise<SessionContext> {
  return defaultResolver.resolve(event)
}

export function invalidateSessionContextCache(event: H3Event): void {
  defaultResolver.invalidate(event)
}

export function isSessionDomainError(
  error: unknown
): error is UnauthenticatedError | ReauthRequiredError | ForbiddenSessionError | NoActiveJournalError | JournalNotFoundError {
  return (
    error instanceof UnauthenticatedError ||
    error instanceof ReauthRequiredError ||
    error instanceof ForbiddenSessionError ||
    error instanceof NoActiveJournalError ||
    error instanceof JournalNotFoundError
  )
}

/**
 * Map session policy errors and upstream 401 Google API failures into H3 HTTP errors (`401` / `403` / `400` / `404`).
 */
export function rethrowSessionError(error: unknown, fallbackMessage = 'Request failed'): never {
  if (isSessionDomainError(error)) {
    throw createError({
      statusCode: error.statusCode,
      statusMessage: error.message,
    })
  }
  const upstreamStatus = getGoogleHttpStatus(error)
  if (upstreamStatus === 401) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Google session expired or revoked. Please re-authenticate.',
    })
  }
  if (error && typeof error === 'object' && 'statusCode' in error && typeof (error as { statusCode?: unknown }).statusCode === 'number') {
    throw error
  }
  throw createError({
    statusCode: 500,
    statusMessage: `${fallbackMessage}: ${getErrorMessage(error)}`,
  })
}
