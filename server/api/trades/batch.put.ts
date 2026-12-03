import { defineEventHandler, readBody, createError } from 'h3'
import { executeTradeMutationWithMediaCleanup } from '../../media/driveMediaStore'
import { resolveTradeRepository, rethrowTradeRouteError } from '../../repositories/tradeRepositoryContext'
import type { Trade, TradePatch } from '../../../types'

export default defineEventHandler(async (event): Promise<{ success: boolean; count: number; trades?: Trade[]; message?: string }> => {
  try {
    const body = await readBody<Array<{ id?: string } & TradePatch>>(event)

    if (!Array.isArray(body)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Request body must be an array of trades.',
      })
    }

    if (body.length === 0) {
      return { success: true, count: 0, trades: [] }
    }

    const validPatches: Array<{ id: string } & TradePatch> = []
    for (const item of body) {
      const trimmedId = item && typeof item === 'object' && item.id ? String(item.id).trim() : ''
      if (!trimmedId) {
        throw createError({
          statusCode: 400,
          statusMessage: 'Each trade update must include a valid trade ID.',
        })
      }
      validPatches.push({ ...item, id: trimmedId })
    }

    const { repo, getDriveMediaClient } = await resolveTradeRepository(event, {
      requireWritableSpreadsheet: true,
    })

    const trades = await executeTradeMutationWithMediaCleanup({
      repo,
      getDriveMediaClient,
      targetTradeIds: validPatches.map(p => p.id),
      shouldCheckMedia: validPatches.some(patch => 'beforePictures' in patch || 'afterPictures' in patch),
      mutate: () => repo.updateMany(validPatches),
      extractUpdatedTrades: updated => updated,
    })

    return { success: true, count: trades.length, trades }
  } catch (error: unknown) {
    console.error('[Trades Batch PUT API Error]:', error)
    rethrowTradeRouteError(error, 'Failed to batch update trades')
  }
})
