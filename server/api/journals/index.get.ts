import { defineEventHandler } from 'h3'
import type { JournalManifest, SessionMode } from '~/types'
import { resolveSessionContext, rethrowSessionError } from '../../session/sessionContext'

export default defineEventHandler(async (event): Promise<JournalManifest & { mode: SessionMode }> => {
  try {
    const ctx = await resolveSessionContext(event)

    if (ctx.mode !== 'user') {
      return {
        mode: ctx.mode,
        activeJournalId: ctx.activeSpreadsheetId,
        journals: ctx.activeSpreadsheetId
          ? [
              {
                id: ctx.activeSpreadsheetId,
                title: 'Live Demo Sandbox',
                lastOpenedAt: new Date().toISOString(),
              },
            ]
          : [],
      }
    }

    const store = await ctx.getJournalManifestStore()
    const manifest = await store.getManifest()
    if (ctx.activeSpreadsheetId !== manifest.activeJournalId) {
      await ctx.setActiveSpreadsheetId(manifest.activeJournalId)
    }

    return {
      mode: ctx.mode,
      ...manifest,
    }
  } catch (error: unknown) {
    rethrowSessionError(error, 'Failed to load journals')
  }
})
