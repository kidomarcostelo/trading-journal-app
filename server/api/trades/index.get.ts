import { defineEventHandler } from 'h3'
import { resolveTradeRepository, rethrowTradeRouteError } from '../../repositories/tradeRepositoryContext'
import type { Trade } from '../../../types'

export default defineEventHandler(async (event): Promise<Trade[]> => {
  try {
    const { repo } = await resolveTradeRepository(event)
    return await repo.list()
  } catch (error: any) {
    console.error('Error fetching trades:', error?.message, error?.response?.data)
    rethrowTradeRouteError(error, 'Failed to fetch trades')
  }
})
