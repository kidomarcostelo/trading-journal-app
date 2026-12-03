import { createError, type H3Event } from 'h3'
import type { NewTradeInput, Trade, TradePatch } from '~/types'
import { getColumnLetter } from '../utils/googleSheets'
import { getMockTrades } from '../utils/mockData'
import { seedSpreadsheet } from '../utils/seeder'
import type { DriveMediaClient } from '../media/driveMediaStore'
import {
  isSessionDomainError,
  NoActiveJournalError,
  resolveSessionContext,
  rethrowSessionError,
  type SessionContext,
} from '../session/sessionContext'
import { GoogleSheetsTradeAdapter, type SheetsClient } from './googleSheetsTradeAdapter'
import { InMemoryTradeAdapter } from './inMemoryTradeAdapter'
import { createTradeRepository, type TradeRepository, type TradeStorageAdapter } from './tradeRepository'
import { applyTradePatch, buildCreatedTrade, DuplicateTradeIdError, TradeNotFoundError } from './tradeSchema'

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message)
  }
  return 'Unknown error'
}

export interface TradeRepositoryContext {
  repo: TradeRepository
  isDemoOrGuest: boolean
  registerNewPair?: (pair: string) => Promise<void>
  getDriveMediaClient?: () => Promise<DriveMediaClient>
}

class DemoSandboxTradeAdapter implements TradeStorageAdapter {
  private readonly getClient: () => Promise<SheetsClient>
  private readonly demoSpreadsheetId: string | null

  constructor(getClient: () => Promise<SheetsClient>, demoSpreadsheetId: string | null) {
    this.getClient = getClient
    this.demoSpreadsheetId = demoSpreadsheetId
  }

  async list(): Promise<Trade[]> {
    if (this.demoSpreadsheetId) {
      try {
        const client = await this.getClient()
        const adapter = new GoogleSheetsTradeAdapter({
          client,
          spreadsheetId: this.demoSpreadsheetId,
          writable: false,
        })
        const trades = await adapter.list()
        if (trades.length > 0) {
          return trades
        }
        console.log('[Trades API] Demo spreadsheet is empty. Auto-seeding...')
        seedSpreadsheet(client, this.demoSpreadsheetId).catch((err: unknown) =>
          console.error('Auto-seed error:', getErrorMessage(err))
        )
      } catch (e: unknown) {
        console.warn('Failed to fetch from demo spreadsheet, fallback to mock data:', getErrorMessage(e))
      }
    }
    return getMockTrades()
  }

  async create(input: NewTradeInput): Promise<Trade> {
    return buildCreatedTrade(input, input.id ? String(input.id).trim() : `demo-${Date.now()}`)
  }

  async update(id: string, patch: TradePatch): Promise<Trade> {
    const trades = await this.list()
    const targetId = String(id).trim()
    const existing = trades.find(t => t.id === targetId)
    if (!existing) {
      if (targetId.startsWith('demo-')) {
        return applyTradePatch(buildCreatedTrade({}, targetId), patch)
      }
      throw new TradeNotFoundError(targetId)
    }
    return applyTradePatch(existing, patch)
  }

  async updateMany(patches: Array<{ id: string } & TradePatch>): Promise<Trade[]> {
    if (patches.length === 0) return []
    const trades = await this.list()
    const byId = new Map(trades.map(t => [t.id, t]))

    return patches.map(({ id, ...patch }) => {
      const targetId = String(id).trim()
      const existing = byId.get(targetId)
      if (existing) {
        return applyTradePatch(existing, patch)
      }
      if (targetId.startsWith('demo-')) {
        return applyTradePatch(buildCreatedTrade({}, targetId), patch)
      }
      throw new TradeNotFoundError(targetId)
    })
  }

  async delete(): Promise<void> {
    // Demo sandbox deletes are intentionally non-destructive
  }
}

async function registerPairInChips(client: SheetsClient, spreadsheetId: string, pair: string): Promise<void> {
  const normalizedPair = pair.trim()
  if (!normalizedPair) return
  try {
    const chipsResponse = await client.spreadsheets.values.get({
      spreadsheetId,
      range: 'Chips!A:ZZ',
      majorDimension: 'COLUMNS',
    })

    const columns = chipsResponse.data.values || []
    const pairsColIndex = columns.findIndex((col: unknown[]) =>
      ['pairs', 'pair'].includes(String(col[0] ?? '').trim().toLowerCase())
    )

    if (pairsColIndex === -1) return

    const pairsCol = columns[pairsColIndex]
    const existingPairs = pairsCol.slice(1).map((p: unknown) => String(p ?? '').trim().toLowerCase())
    if (existingPairs.includes(normalizedPair.toLowerCase())) return

    const colLetter = getColumnLetter(pairsColIndex)
    const nextRow = pairsCol.length + 1
    await client.spreadsheets.values.update({
      spreadsheetId,
      range: `Chips!${colLetter}${nextRow}`,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: [[normalizedPair]] },
    })
  } catch (chipError: unknown) {
    console.warn('[Trades POST] Failed to update Chips sheet with new pair:', getErrorMessage(chipError))
  }
}

/**
 * Resolve the TradeRepository from an already-resolved SessionContext (used by routes & internal workflows).
 */
export async function resolveTradeRepositoryForContext(
  ctx: SessionContext,
  options: { requireWritableSpreadsheet?: boolean } = {}
): Promise<TradeRepositoryContext> {
  if (ctx.mode !== 'user') {
    return {
      repo: createTradeRepository(
        new DemoSandboxTradeAdapter(() => ctx.getGoogleSheetsClient(), ctx.activeSpreadsheetId)
      ),
      isDemoOrGuest: true,
    }
  }

  const spreadsheetId = await ctx.resolveActiveSpreadsheetId()
  if (!spreadsheetId) {
    if (options.requireWritableSpreadsheet) {
      throw new NoActiveJournalError()
    }
    return {
      repo: createTradeRepository(new InMemoryTradeAdapter([])),
      isDemoOrGuest: false,
    }
  }

  const client = await ctx.getGoogleSheetsClient()
  const getDriveClient = ctx.getGoogleDriveClient
  return {
    repo: createTradeRepository(
      new GoogleSheetsTradeAdapter({
        client,
        spreadsheetId,
        writable: true,
      })
    ),
    isDemoOrGuest: false,
    registerNewPair: (pair: string) => registerPairInChips(client, spreadsheetId, pair),
    getDriveMediaClient: getDriveClient ? () => getDriveClient() : undefined,
  }
}

/**
 * Resolve the active TradeRepository and write context for an incoming request.
 */
export async function resolveTradeRepository(
  event: H3Event,
  options: { requireWritableSpreadsheet?: boolean } = {}
): Promise<TradeRepositoryContext> {
  const ctx = await resolveSessionContext(event)
  return resolveTradeRepositoryForContext(ctx, options)
}

/**
 * Translate repository and session domain errors (`TradeNotFoundError` -> 404, `401`/`403`/`400`/`409`)
 * into H3 HTTP errors.
 */
export function rethrowTradeRouteError(error: unknown, fallbackMessage: string): never {
  if (error instanceof TradeNotFoundError || error instanceof DuplicateTradeIdError) {
    throw createError({
      statusCode: error.statusCode,
      statusMessage: error.message,
    })
  }
  rethrowSessionError(error, fallbackMessage)
}
