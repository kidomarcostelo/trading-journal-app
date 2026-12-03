import { readBody, type H3Event } from 'h3'
import type { JournalManifest, SessionMode } from '~/types'
import {
  ForbiddenSessionError,
  invalidateSessionContextCache,
  resolveSessionContext,
} from '../session/sessionContext'
import {
  type BootstrapperSheetsClient,
  type BootstrapResult,
  rethrowBootstrapError,
} from './spreadsheetBootstrapper'

export interface JournalProvisioningResponse extends JournalManifest {
  mode: SessionMode
  spreadsheetId: string
  title: string
  createdTabs: string[]
}

export function extractSheetUrlOrIdInput(body: Record<string, unknown> | null | undefined): string {
  if (!body || typeof body !== 'object') return ''
  const raw = body.sheetUrlOrId ?? body.spreadsheetUrl ?? body.spreadsheetId ?? body.url
  return typeof raw === 'string' ? raw : ''
}

/**
 * Shared SessionContext guard, request body parsing, Google Sheets client acquisition,
 * JournalManifest registration/activation, and session cache invalidation for provisioning routes.
 */
export async function runJournalProvisioning(
  event: H3Event,
  options: {
    forbiddenMessage: string
    fallbackErrorMessage: string
  },
  action: (client: BootstrapperSheetsClient, body: Record<string, unknown> | null) => Promise<BootstrapResult>
): Promise<JournalProvisioningResponse> {
  try {
    const ctx = await resolveSessionContext(event)
    if (!ctx.canPersist || ctx.mode !== 'user') {
      throw new ForbiddenSessionError(options.forbiddenMessage)
    }

    const body = await readBody<Record<string, unknown> | null>(event)
    const client = await ctx.getGoogleSheetsClient()
    const result = await action(client, body)

    const store = await ctx.getJournalManifestStore()
    const manifest = await store.registerJournal(
      { id: result.spreadsheetId, title: result.title },
      true
    )
    await ctx.setActiveSpreadsheetId(manifest.activeJournalId)
    invalidateSessionContextCache(event)

    return {
      mode: ctx.mode,
      ...manifest,
      spreadsheetId: result.spreadsheetId,
      title: result.title,
      createdTabs: result.createdTabs,
    }
  } catch (error: unknown) {
    rethrowBootstrapError(error, options.fallbackErrorMessage)
  }
}
