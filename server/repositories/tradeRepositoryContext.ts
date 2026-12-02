import { createError, type H3Event } from 'h3'
import type { NewTradeInput, Trade, TradePatch } from '~/types'
import { getColumnLetter, getSheetsClient } from '../utils/googleSheets'
import { getMockTrades } from '../utils/mockData'
import { seedSpreadsheet } from '../utils/seeder'
import { GoogleSheetsTradeAdapter } from './googleSheetsTradeAdapter'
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
}

class DemoSandboxTradeAdapter implements TradeStorageAdapter {
  private readonly demoSpreadsheetId?: string

  constructor(demoSpreadsheetId?: string) {
    this.demoSpreadsheetId = demoSpreadsheetId
  }

  async list(): Promise<Trade[]> {
    if (this.demoSpreadsheetId) {
      try {
        const client = await getSheetsClient()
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

async function registerPairInChips(spreadsheetId: string, pair: string): Promise<void> {
  const normalizedPair = pair.trim()
  if (!normalizedPair) return
  try {
    const client = await getSheetsClient()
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
 * Resolve the active TradeRepository and write context for an incoming request.
 */
export async function resolveTradeRepository(
  event: H3Event,
  options: { requireWritableSpreadsheet?: boolean } = {}
): Promise<TradeRepositoryContext> {
  const config = typeof useRuntimeConfig === 'function' ? useRuntimeConfig() : undefined
  const session = typeof getUserSession === 'function' ? await getUserSession(event) : null
  const sessionUser = session?.user as { isGuest?: boolean; email?: string } | undefined
  const isDemoOrGuest = Boolean(
    config?.demoMode || sessionUser?.isGuest || sessionUser?.email === 'guest@portfolio.demo'
  )

  if (isDemoOrGuest) {
    return {
      repo: createTradeRepository(new DemoSandboxTradeAdapter(config?.demoSpreadsheetId)),
      isDemoOrGuest: true,
    }
  }

  const spreadsheetId = config?.googleSpreadsheetId
  if (!spreadsheetId) {
    if (options.requireWritableSpreadsheet) {
      throw createError({
        statusCode: 500,
        statusMessage: 'Google Spreadsheet ID is not configured.',
      })
    }
    return {
      repo: createTradeRepository(new InMemoryTradeAdapter(getMockTrades())),
      isDemoOrGuest: false,
    }
  }

  const client = await getSheetsClient()
  return {
    repo: createTradeRepository(
      new GoogleSheetsTradeAdapter({
        client,
        spreadsheetId,
        writable: true,
      })
    ),
    isDemoOrGuest: false,
    registerNewPair: (pair: string) => registerPairInChips(spreadsheetId, pair),
  }
}

/**
 * Translate repository domain errors (e.g. TradeNotFoundError -> 404, DuplicateTradeIdError -> 409)
 * into H3 HTTP errors.
 */
export function rethrowTradeRouteError(error: unknown, fallbackMessage: string): never {
  if (error instanceof TradeNotFoundError || error instanceof DuplicateTradeIdError) {
    throw createError({
      statusCode: error.statusCode,
      statusMessage: error.message,
    })
  }
  if (error && typeof error === 'object' && 'statusCode' in error && typeof (error as { statusCode?: unknown }).statusCode === 'number') {
    const withStatus = error as { statusCode: number; statusMessage?: unknown; message?: unknown }
    if ('statusMessage' in error) {
      throw error
    }
    throw createError({
      statusCode: withStatus.statusCode,
      statusMessage: getErrorMessage(error),
    })
  }
  throw createError({
    statusCode: 500,
    statusMessage: `${fallbackMessage}: ${getErrorMessage(error)}`,
  })
}
