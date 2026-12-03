import { createError, defineEventHandler, readBody } from 'h3'
import {
  NoActiveJournalError,
  resolveSessionContext,
  rethrowSessionError,
} from '../../session/sessionContext'
import type { ChipCategory } from '../../../types'

export default defineEventHandler(async (event) => {
  try {
    const body = await readBody<ChipCategory[]>(event)
    if (!Array.isArray(body)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Body must be an array of ChipCategory',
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
    const columns = body.map(cat => [cat.id, ...cat.values])

    if (client.spreadsheets.values.clear) {
      await client.spreadsheets.values.clear({
        spreadsheetId,
        range: 'Chips!A:ZZ',
      })
    }

    await client.spreadsheets.values.update({
      spreadsheetId,
      range: 'Chips!A1',
      valueInputOption: 'USER_ENTERED',
      requestBody: {
        majorDimension: 'COLUMNS',
        values: columns,
      },
    })

    return { success: true }
  } catch (error: unknown) {
    console.error('[Config PUT API Error]:', error)
    rethrowSessionError(error, 'Failed to update chip library')
  }
})
