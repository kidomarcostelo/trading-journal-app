import type { H3Event } from 'h3'
import type { JournalConfiguration, SessionMode } from '~/types'
import type { SheetsClient } from '../repositories/googleSheetsTradeAdapter'
import {
  NoActiveJournalError,
  resolveSessionContext,
  rethrowSessionError,
  type SessionContext,
} from '../session/sessionContext'
import {
  cloneJournalConfiguration,
  createEmptyJournalConfiguration,
  createJournalConfigurationStore,
  DEFAULT_DEMO_CONFIGURATION,
  InMemoryJournalConfigurationAdapter,
  normalizeJournalConfiguration,
  type JournalConfigurationStorageAdapter,
  type JournalConfigurationStore,
  type RawJournalConfiguration,
} from '../../utils/journalConfiguration'
import { GoogleSheetsConfigurationAdapter } from './googleSheetsConfigurationAdapter'

export interface JournalConfigurationContext {
  store: JournalConfigurationStore
  mode: SessionMode
  canPersist: boolean
  isDemoOrGuest: boolean
}

class DemoSandboxConfigurationAdapter implements JournalConfigurationStorageAdapter {
  private readonly getClient: () => Promise<SheetsClient>
  private readonly demoSpreadsheetId: string | null

  constructor(getClient: () => Promise<SheetsClient>, demoSpreadsheetId: string | null) {
    this.getClient = getClient
    this.demoSpreadsheetId = demoSpreadsheetId
  }

  async read(): Promise<RawJournalConfiguration | null> {
    if (this.demoSpreadsheetId) {
      try {
        const client = await this.getClient()
        const sheetsAdapter = new GoogleSheetsConfigurationAdapter({
          client,
          spreadsheetId: this.demoSpreadsheetId,
        })
        const raw = await sheetsAdapter.read()
        if (raw) {
          const categories = Array.isArray(raw.categories) && raw.categories.length > 0
            ? raw.categories
            : DEFAULT_DEMO_CONFIGURATION.categories
          const chipLayout = raw.chip_layout ?? {
            panels: DEFAULT_DEMO_CONFIGURATION.panels,
            visibleTradeFormChips: DEFAULT_DEMO_CONFIGURATION.visibleTradeFormChips,
          }
          const hasChecklists =
            raw.strategyChecklists !== undefined ||
            raw.checklistRules !== undefined ||
            raw.tierThresholds !== undefined

          return {
            ...raw,
            categories,
            chip_layout: chipLayout,
            ...(hasChecklists ? {} : { strategyChecklists: DEFAULT_DEMO_CONFIGURATION.strategyChecklists }),
          }
        }
      } catch (error: unknown) {
        console.warn('[Configuration] Failed to read demo spreadsheet, falling back to default demo config:', error)
      }
    }

    return cloneJournalConfiguration(DEFAULT_DEMO_CONFIGURATION)
  }

  async write(config: JournalConfiguration): Promise<JournalConfiguration> {
    // Demo and guest sessions sandbox configuration writes without touching Google Sheets
    return cloneJournalConfiguration(normalizeJournalConfiguration(config))
  }
}

/**
 * Resolve the active `JournalConfigurationStore` and capability metadata from a `SessionContext`.
 */
export async function resolveJournalConfigurationForContext(
  ctx: SessionContext,
  options: { requireWritableSpreadsheet?: boolean } = {}
): Promise<JournalConfigurationContext> {
  if (ctx.mode !== 'user') {
    return {
      store: createJournalConfigurationStore(
        new DemoSandboxConfigurationAdapter(() => ctx.getGoogleSheetsClient(), ctx.activeSpreadsheetId),
        { defaultConfiguration: DEFAULT_DEMO_CONFIGURATION }
      ),
      mode: ctx.mode,
      canPersist: false,
      isDemoOrGuest: true,
    }
  }

  if (options.requireWritableSpreadsheet && !ctx.canPersist) {
    // Trigger SessionContext auth checks (e.g. ReauthRequiredError) cleanly before returning
    await ctx.getGoogleSheetsClient()
  }

  const spreadsheetId = await ctx.resolveActiveSpreadsheetId()
  if (!spreadsheetId) {
    if (options.requireWritableSpreadsheet) {
      throw new NoActiveJournalError()
    }
    return {
      store: createJournalConfigurationStore(
        new InMemoryJournalConfigurationAdapter(createEmptyJournalConfiguration())
      ),
      mode: ctx.mode,
      canPersist: ctx.canPersist,
      isDemoOrGuest: false,
    }
  }

  const client = await ctx.getGoogleSheetsClient()
  return {
    store: createJournalConfigurationStore(
      new GoogleSheetsConfigurationAdapter({
        client,
        spreadsheetId,
      })
    ),
    mode: ctx.mode,
    canPersist: ctx.canPersist,
    isDemoOrGuest: false,
  }
}

/**
 * Resolve the active `JournalConfigurationStore` and workspace mode for an incoming H3 request.
 */
export async function resolveJournalConfiguration(
  event: H3Event,
  options: { requireWritableSpreadsheet?: boolean } = {}
): Promise<JournalConfigurationContext> {
  const ctx = await resolveSessionContext(event)
  return resolveJournalConfigurationForContext(ctx, options)
}

export function rethrowConfigurationRouteError(error: unknown, fallbackMessage: string): never {
  rethrowSessionError(error, fallbackMessage)
}
