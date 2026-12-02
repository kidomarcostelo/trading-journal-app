import { defineEventHandler, readBody, createError } from 'h3'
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

    const { repo } = await resolveTradeRepository(event, {
      requireWritableSpreadsheet: true,
    })

    const patch: TradePatch & { id?: unknown } = { ...body }
    delete patch.id
    const trade = await repo.update(tradeId, patch)

    return { success: true, trade }
  } catch (error: unknown) {
    console.error('[Trades PUT API Error]:', error)
    rethrowTradeRouteError(error, 'Failed to update trade')
  }
})
