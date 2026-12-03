import { defineEventHandler } from 'h3'
import {
  ForbiddenSessionError,
  NoActiveJournalError,
  resolveSessionContext,
  rethrowSessionError,
} from '../../session/sessionContext'
import { seedSpreadsheet } from '../../utils/seeder'

export default defineEventHandler(async (event) => {
  try {
    const ctx = await resolveSessionContext(event)
    if (!ctx.canPersist) {
      throw new ForbiddenSessionError('Cannot seed live spreadsheets in demo or guest mode.')
    }

    const spreadsheetId = await ctx.resolveActiveSpreadsheetId()
    if (!spreadsheetId) {
      throw new NoActiveJournalError()
    }

    const client = await ctx.getGoogleSheetsClient()
    const success = await seedSpreadsheet(client, spreadsheetId)
    return { success, spreadsheetId }
  } catch (error: unknown) {
    rethrowSessionError(error, 'Failed to seed spreadsheet')
  }
})
