import { defineEventHandler, getQuery, createError } from 'h3'
import { executeTradeMutationWithMediaCleanup } from '../../media/driveMediaStore'
import { resolveTradeRepository, rethrowTradeRouteError } from '../../repositories/tradeRepositoryContext'

export default defineEventHandler(async (event): Promise<{ success: boolean }> => {
  try {
    const query = getQuery(event)
    const tradeId = query.id ? String(query.id).trim() : ''

    if (!tradeId) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Trade ID is required for deletion.',
      })
    }

    const { repo, getDriveMediaClient } = await resolveTradeRepository(event, {
      requireWritableSpreadsheet: true,
    })

    await executeTradeMutationWithMediaCleanup({
      repo,
      getDriveMediaClient,
      targetTradeIds: [tradeId],
      shouldCheckMedia: true,
      mutate: () => repo.delete(tradeId),
      extractUpdatedTrades: () => [],
    })

    return { success: true }
  } catch (error: unknown) {
    console.error('[Trades DELETE API Error]:', error)
    rethrowTradeRouteError(error, 'Failed to delete trade')
  }
})
