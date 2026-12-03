import { defineEventHandler } from 'h3'
import type { ClientSessionContext } from '~/types'
import { ReauthRequiredError, resolveSessionContext, rethrowSessionError } from '../../session/sessionContext'

export default defineEventHandler(async (event): Promise<ClientSessionContext> => {
  try {
    const ctx = await resolveSessionContext(event)
    if (ctx.mode === 'user' && !ctx.needsReauth && !ctx.activeSpreadsheetId) {
      try {
        await ctx.resolveActiveSpreadsheetId()
      } catch (err: unknown) {
        if (!(err instanceof ReauthRequiredError)) {
          console.warn('[Session API] Failed to resolve active Spreadsheet ID:', err)
        }
      }
    }
    return ctx.toClientContext()
  } catch (error: unknown) {
    rethrowSessionError(error, 'Failed to resolve session context')
  }
})
