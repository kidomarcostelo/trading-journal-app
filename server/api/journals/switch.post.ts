import { createError, defineEventHandler, readBody } from 'h3'
import type { JournalManifest, SessionMode } from '~/types'
import {
  ForbiddenSessionError,
  invalidateSessionContextCache,
  resolveSessionContext,
  rethrowSessionError,
} from '../../session/sessionContext'

export default defineEventHandler(async (event): Promise<JournalManifest & { mode: SessionMode }> => {
  try {
    const body = await readBody<{ journalId?: unknown } | null>(event)
    const journalId = typeof body?.journalId === 'string' ? body.journalId.trim() : ''

    if (!journalId) {
      throw createError({
        statusCode: 400,
        statusMessage: 'journalId is required to switch Journals.',
      })
    }

    const ctx = await resolveSessionContext(event)
    if (!ctx.canPersist) {
      throw new ForbiddenSessionError('Cannot switch Journals in demo or guest mode.')
    }

    const store = await ctx.getJournalManifestStore()
    const manifest = await store.switchActiveJournal(journalId)
    await ctx.setActiveSpreadsheetId(manifest.activeJournalId)
    invalidateSessionContextCache(event)

    return {
      mode: ctx.mode,
      ...manifest,
    }
  } catch (error: unknown) {
    rethrowSessionError(error, 'Failed to switch Journal')
  }
})
