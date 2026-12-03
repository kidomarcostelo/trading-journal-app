import { defineEventHandler, getQuery } from 'h3'
import { resolveTradeRepositoryForContext } from '../../repositories/tradeRepositoryContext'
import { resolveSessionContext, rethrowSessionError } from '../../session/sessionContext'
import type { Trade } from '~/types'

export function calculateRiskOfRuin(winRate: number, riskPerTrade: number, edge: number): number {
  if (winRate === 0) return 1
  if (winRate === 1) return 0
  if (edge === 0) return 1

  // Formula: ((1 - W) / (1 + W)) ^ (Risk / Edge)
  const base = (1 - winRate) / (1 + winRate)
  const exponent = riskPerTrade / edge

  const risk = Math.pow(base, exponent)
  return isNaN(risk) ? 1 : Math.min(risk, 1) // Cap at 1 (100%)
}

export function generateEquityCurve(trades: Trade[], initialBalance: number): { date: string; equity: number }[] {
  const curve = [{ date: 'Initial', equity: initialBalance }]

  const closedTrades = trades
    .filter(t => t.status === 'Closed' && t.pnl !== undefined && t.date)
    .sort((a, b) => new Date(a.date!).getTime() - new Date(b.date!).getTime())

  let currentEquity = initialBalance
  for (const trade of closedTrades) {
    currentEquity += Number(trade.pnl)
    curve.push({
      date: trade.date!,
      equity: currentEquity,
    })
  }

  return curve
}

export default defineEventHandler(async (event) => {
  try {
    const query = getQuery(event)
    const initialBalance = Number(query.initialBalance) || 0
    const riskPerTrade = Number(query.riskPerTrade) || 0.02

    const ctx = await resolveSessionContext(event)
    const { repo } = await resolveTradeRepositoryForContext(ctx)
    const trades = await repo.list()

    const closedTrades = trades.filter(t => t.status === 'Closed' && t.pnl !== undefined)
    const winningTrades = closedTrades.filter(t => Number(t.pnl) > 0)
    const losingTrades = closedTrades.filter(t => Number(t.pnl) < 0)

    const winRate = closedTrades.length > 0 ? winningTrades.length / closedTrades.length : 0

    const totalWin = winningTrades.reduce((sum, t) => sum + Number(t.pnl), 0)
    const totalLoss = losingTrades.reduce((sum, t) => sum + Math.abs(Number(t.pnl)), 0)

    const avgWin = winningTrades.length > 0 ? totalWin / winningTrades.length : 0
    const avgLoss = losingTrades.length > 0 ? totalLoss / losingTrades.length : 0

    const lossRate = 1 - winRate
    const edge = avgWin * winRate - avgLoss * lossRate

    const riskOfRuin = calculateRiskOfRuin(winRate, riskPerTrade, edge)
    const equityCurve = generateEquityCurve(trades, initialBalance)

    return {
      riskOfRuin,
      equityCurve,
      metrics: {
        winRate,
        edge,
        riskPerTrade,
        avgWin,
        avgLoss,
      },
    }
  } catch (error: unknown) {
    rethrowSessionError(error, 'Failed to calculate risk analytics')
  }
})
