import { defineEventHandler, readBody, createError } from 'h3'
import { resolveTradeRepository, rethrowTradeRouteError } from '../../repositories/tradeRepositoryContext'
import type { NewTradeInput, Trade } from '../../../types'

export default defineEventHandler(async (event): Promise<Trade> => {
  try {
    const body = await readBody<NewTradeInput>(event)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Request body must be a JSON object.',
      })
    }

    const { repo, registerNewPair } = await resolveTradeRepository(event, {
      requireWritableSpreadsheet: true,
    })

    const created = await repo.create(body)

    if (created.pair && registerNewPair) {
      await registerNewPair(created.pair)
    }

    return created
  } catch (error: unknown) {
    console.error('[Trades POST API Error]:', error)
    rethrowTradeRouteError(error, 'Failed to create trade')
  }
})
