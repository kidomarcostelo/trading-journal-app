import { defineEventHandler } from 'h3'
import type { TradeRepository } from '../../repositories/tradeRepository'
import { resolveTradeRepositoryForContext } from '../../repositories/tradeRepositoryContext'
import {
  ForbiddenSessionError,
  resolveSessionContext,
  rethrowSessionError,
} from '../../session/sessionContext'
import { getHistoricalHighLow } from '~/server/utils/marketData'
import type { TradePatch } from '~/types'

export async function runBackfillForRepository(repo: TradeRepository) {
  const trades = await repo.list()

  const toBackfill = trades.filter(t => {
    const status = String(t.status || '').toLowerCase()
    const hasDates = Boolean(t.date && t.exitDate)
    const hasEntryPrice = t.entryPrice !== undefined && !isNaN(t.entryPrice)
    const isMissingMetrics = t.mae === undefined || t.mfe === undefined
    return status === 'closed' && hasDates && hasEntryPrice && isMissingMetrics
  })

  if (toBackfill.length === 0) {
    return { success: true, processed: 0, message: 'No trades need backfilling.' }
  }

  const updates: Array<{ id: string } & TradePatch> = []

  for (const trade of toBackfill) {
    try {
      const pair = trade.pair || ''
      const start = trade.date || ''
      const end = trade.exitDate || ''
      const entryPrice = Number(trade.entryPrice)
      const direction = String(trade.direction || '').toLowerCase()

      if (!pair || !start || !end || isNaN(entryPrice)) continue

      const { high, low } = await getHistoricalHighLow(pair, start, end)

      let mae = 0
      let mfe = 0

      if (direction === 'long' || direction === 'buy') {
        mae = Math.max(0, entryPrice - low)
        mfe = Math.max(0, high - entryPrice)
      } else if (direction === 'short' || direction === 'sell') {
        mae = Math.max(0, high - entryPrice)
        mfe = Math.max(0, entryPrice - low)
      }

      updates.push({
        id: trade.id,
        mae: Number(mae.toFixed(2)),
        mfe: Number(mfe.toFixed(2)),
      })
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
