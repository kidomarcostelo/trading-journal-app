import { createError, sendRedirect } from 'h3'
import {
  bootstrapSessionManifestFromTokens,
  GOOGLE_OAUTH_SCOPES,
  hasRequiredGoogleScopes,
  isEmailAllowed,
  rethrowSessionError,
  type SessionRuntimeConfig,
} from '../../session/sessionContext'

export default defineOAuthGoogleEventHandler({
  config: {
    scope: [...GOOGLE_OAUTH_SCOPES],
    authorizationParams: {
      access_type: 'offline',
      prompt: 'consent',
    },
  },

  async onSuccess(event, { user, tokens }) {
    try {
      const config = typeof useRuntimeConfig === 'function'
        ? (useRuntimeConfig(event) as SessionRuntimeConfig)
        : ({} as SessionRuntimeConfig)

      if (!isEmailAllowed(user?.email, config.allowedEmail)) {
        throw createError({
          statusCode: 403,
          statusMessage: 'Forbidden - Access Denied',
        })
      }

      const accessToken = String(tokens?.access_token || '')
      const refreshToken = tokens?.refresh_token ? String(tokens.refresh_token) : undefined
      const expiresInSeconds = Number(tokens?.expires_in) || 3600
      const expiresAt = Date.now() + expiresInSeconds * 1000
      const grantedScope = typeof tokens?.scope === 'string' ? tokens.scope : ''

      let activeSpreadsheetId: string | null | undefined

      if (!config.demoMode && accessToken && hasRequiredGoogleScopes(grantedScope)) {
        try {
          activeSpreadsheetId = await bootstrapSessionManifestFromTokens(
            { accessToken, refreshToken, expiresAt },
            config
          )
        } catch (bootstrapError: unknown) {
          console.warn('[OAuth Google] Failed initial Journal manifest bootstrap:', bootstrapError)
        }
      }

      await replaceUserSession(event, {
        user: {
          email: user.email,
          name: user.name,
          picture: user.picture,
          isGuest: false,
        },
        secure: {
          googleAccessToken: accessToken,
          googleRefreshToken: refreshToken,
          googleTokenExpiresAt: expiresAt,
          googleScope: grantedScope,
          ...(activeSpreadsheetId !== undefined ? { activeSpreadsheetId } : {}),
        },
      })

      return sendRedirect(event, '/')
    } catch (error: unknown) {
      rethrowSessionError(error, 'Google OAuth sign-in failed')
    }
  },
})
