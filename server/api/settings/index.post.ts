import { createError, defineEventHandler, readBody } from 'h3'
import {
  NoActiveJournalError,
  resolveSessionContext,
  rethrowSessionError,
} from '../../session/sessionContext'
import { saveSettings } from '../../utils/settings'

export default defineEventHandler(async (event) => {
  try {
    const body = await readBody<{ key?: string; value?: unknown } & Record<string, unknown>>(event)

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Invalid body',
      })
    }

    const ctx = await resolveSessionContext(event)
    if (!ctx.canPersist) {
      return { success: true }
    }

    const spreadsheetId = await ctx.resolveActiveSpreadsheetId()
    if (!spreadsheetId) {
      throw new NoActiveJournalError()
    }

    const client = await ctx.getGoogleSheetsClient()

    if (body.key && body.value !== undefined) {
      await saveSettings(client, spreadsheetId, body.key, body.value)
      return { success: true }
    }

    await saveSettings(client, spreadsheetId, 'chip_layout', body)
    return { success: true }
  } catch (error: unknown) {
    rethrowSessionError(error, 'Failed to save settings')
  }
})
