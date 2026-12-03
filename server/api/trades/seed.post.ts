import { defineEventHandler } from 'h3'
import {
  ForbiddenSessionError,
  isEmailAllowed,
  NoActiveJournalError,
  parseAllowedEmails,
  resolveSessionContext,
  rethrowSessionError,
} from '../../session/sessionContext'
import { seedSpreadsheet } from '../../utils/seeder'

export default defineEventHandler(async (event) => {
  try {
    const ctx = await resolveSessionContext(event)
    if (!ctx.canPersist || ctx.mode !== 'user') {
      throw new ForbiddenSessionError('Cannot seed live spreadsheets in demo or guest mode.')
    }

    const config = typeof useRuntimeConfig === 'function' ? useRuntimeConfig(event) : undefined
    const allowlist = parseAllowedEmails(config?.allowedEmail)
    if (allowlist.length === 0 || !isEmailAllowed(ctx.user?.email, config?.allowedEmail)) {
      throw new ForbiddenSessionError('Demo sample seeding is restricted to authorized administrators.')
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
