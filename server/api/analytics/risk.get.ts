import { defineEventHandler, getQuery } from 'h3'
import { calculateRiskOverview } from '~/utils/analytics'
import { resolveTradeRepositoryForContext } from '../../repositories/tradeRepositoryContext'
import { resolveSessionContext, rethrowSessionError } from '../../session/sessionContext'

function parseQueryNumber(raw: unknown, fallback: number, allowZero: boolean): number {
  if (raw === undefined || raw === null) return fallback
  const trimmed = String(raw).trim()
  if (trimmed === '') return fallback

  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed)) return fallback
  if (allowZero ? parsed < 0 : parsed <= 0) return fallback
  return parsed
}

export default defineEventHandler(async (event) => {
  try {
    const query = getQuery(event)
    const initialBalance = parseQueryNumber(query.initialBalance, 10000, true)
    const riskPerTrade = parseQueryNumber(query.riskPerTrade, 0.02, false)

    const ctx = await resolveSessionContext(event)
    const { repo } = await resolveTradeRepositoryForContext(ctx)
    const trades = await repo.list()

    const { riskOfRuin, equityCurve, metrics } = calculateRiskOverview(trades, initialBalance, riskPerTrade)

    return {
      riskOfRuin,
      equityCurve,
      metrics,
    }
  } catch (error: unknown) {
    rethrowSessionError(error, 'Failed to calculate risk analytics')
  }
})
