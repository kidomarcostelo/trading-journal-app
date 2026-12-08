import { createError, defineEventHandler, getRouterParam } from 'h3'
import type { JournalManifest, SessionMode } from '~/types'
import {
  ForbiddenSessionError,
  invalidateSessionContextCache,
  resolveSessionContext,
  rethrowSessionError,
} from '../../session/sessionContext'

export default defineEventHandler(async (event): Promise<JournalManifest & { mode: SessionMode }> => {
  try {
    const journalId = getRouterParam(event, 'id')?.trim() || ''
    if (!journalId) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Journal ID is required to unlink a Journal.',
      })
    }

    const ctx = await resolveSessionContext(event)
    if (!ctx.canPersist) {
      throw new ForbiddenSessionError('Cannot unlink Journals in demo or guest mode.')
    }

    const store = await ctx.getJournalManifestStore()
    const manifest = await store.unlinkJournal(journalId)
    await ctx.setActiveSpreadsheetId(manifest.activeJournalId)
    invalidateSessionContextCache(event)

    return {
      mode: ctx.mode,
      ...manifest,
    }
  } catch (error: unknown) {
    rethrowSessionError(error, 'Failed to unlink Journal')
  }
})
