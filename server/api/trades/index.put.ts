import { defineEventHandler, readBody, createError } from 'h3'
import { executeTradeMutationWithMediaCleanup } from '../../media/driveMediaStore'
import { resolveTradeRepository, rethrowTradeRouteError } from '../../repositories/tradeRepositoryContext'
import type { Trade, TradePatch } from '../../../types'

export default defineEventHandler(async (event): Promise<{ success: boolean; trade: Trade }> => {
  try {
    const body = await readBody<({ id?: string } & TradePatch) | null>(event)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Trade ID is required for updates.',
      })
    }

    const tradeId = body.id ? String(body.id).trim() : ''
    if (!tradeId) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Trade ID is required for updates.',
      })
    }

    const { repo, getDriveMediaClient } = await resolveTradeRepository(event, {
      requireWritableSpreadsheet: true,
    })

    const patch: TradePatch & { id?: unknown } = { ...body }
    delete patch.id

    const trade = await executeTradeMutationWithMediaCleanup({
      repo,
      getDriveMediaClient,
      targetTradeIds: [tradeId],
      shouldCheckMedia: 'beforePictures' in patch || 'afterPictures' in patch,
      mutate: () => repo.update(tradeId, patch),
      extractUpdatedTrades: updated => [updated],
    })

    return { success: true, trade }
  } catch (error: unknown) {
    console.error('[Trades PUT API Error]:', error)
    rethrowTradeRouteError(error, 'Failed to update trade')
  }
})
