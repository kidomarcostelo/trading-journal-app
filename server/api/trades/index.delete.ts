import { defineEventHandler, getQuery, createError } from 'h3'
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

    const { repo } = await resolveTradeRepository(event, {
      requireWritableSpreadsheet: true,
    })

    await repo.delete(tradeId)
    return { success: true }
  } catch (error: unknown) {
    console.error('[Trades DELETE API Error]:', error)
    rethrowTradeRouteError(error, 'Failed to delete trade')
  }
})
