import { defineEventHandler } from 'h3'
import type { TradeRepository } from '../../repositories/tradeRepository'
import { resolveTradeRepositoryForContext } from '../../repositories/tradeRepositoryContext'
import {
  ForbiddenSessionError,
  resolveSessionContext,
  rethrowSessionError,
} from '../../session/sessionContext'
import {
  defaultMarketDataAdapter,
  normalizeMarketSymbol,
  type MarketDataAdapter,
} from '~/server/utils/marketData'
import type { TradePatch } from '~/types'
import { isClosedTrade } from '~/utils/analytics'

function normalizeTradeDirection(direction?: string): 'long' | 'short' | null {
  const normalized = String(direction || '').trim().toLowerCase()
  if (normalized === 'long' || normalized === 'buy') return 'long'
  if (normalized === 'short' || normalized === 'sell') return 'short'
  return null
}

export async function runBackfillForRepository(
  repo: TradeRepository,
  marketDataAdapter: MarketDataAdapter = defaultMarketDataAdapter
) {
  const trades = await repo.list()

  const toBackfill = trades.filter(t => {
    const startDate = t.date || t.createdAt
    const hasDates = Boolean(startDate && t.exitDate)
    const hasEntryPrice = t.entryPrice !== undefined && t.entryPrice !== null && Number.isFinite(Number(t.entryPrice))
    const hasDirection = normalizeTradeDirection(t.direction) !== null
    const hasPair = Boolean(normalizeMarketSymbol(t.pair || ''))
    const isMissingMetrics =
      t.mae === undefined || t.mae === null || t.mfe === undefined || t.mfe === null
    return isClosedTrade(t) && hasDates && hasEntryPrice && hasDirection && hasPair && isMissingMetrics
  })

  if (toBackfill.length === 0) {
    return { success: true, processed: 0, message: 'No trades need backfilling.' }
  }

  const updates: Array<{ id: string } & TradePatch> = []

  for (const trade of toBackfill) {
    try {
      const symbol = normalizeMarketSymbol(trade.pair || '')
      const start = trade.date || trade.createdAt || ''
      const end = trade.exitDate || ''
      const entryPrice = Number(trade.entryPrice)
      const direction = normalizeTradeDirection(trade.direction)

      if (!symbol || !start || !end || !Number.isFinite(entryPrice) || !direction) continue

      const { high, low } = await marketDataAdapter.getHistoricalHighLow(symbol, start, end)

      const mae = direction === 'long'
        ? Math.max(0, entryPrice - low)
        : Math.max(0, high - entryPrice)
      const mfe = direction === 'long'
        ? Math.max(0, high - entryPrice)
        : Math.max(0, entryPrice - low)

      const patch: { id: string } & TradePatch = { id: trade.id }
      if (trade.mae === undefined || trade.mae === null) {
        patch.mae = Number(mae.toFixed(4))
      }
      if (trade.mfe === undefined || trade.mfe === null) {
        patch.mfe = Number(mfe.toFixed(4))
      }
      updates.push(patch)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown error'
      console.error(`[Backfill] Error processing trade ${trade.id}:`, msg)
    }
  }

  if (updates.length > 0) {
    await repo.updateMany(updates)
  }

  return {
    success: true,
    processed: updates.length,
    totalFound: toBackfill.length,
  }
}

export default defineEventHandler(async (event) => {
  try {
    const ctx = await resolveSessionContext(event)
    if (!ctx.canPersist) {
      throw new ForbiddenSessionError('Cannot persist backfilled metrics in demo or guest mode.')
    }

    const { repo } = await resolveTradeRepositoryForContext(ctx, {
      requireWritableSpreadsheet: true,
    })

    return await runBackfillForRepository(repo)
  } catch (error: unknown) {
    console.error('[Backfill API] Error:', error)
    rethrowSessionError(error, 'Backfill failed')
  }
})
