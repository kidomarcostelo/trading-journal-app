import type { Trade } from '~/types'

export const useAnalytics = () => {
  const parseNumber = (val: unknown): number => {
    if (typeof val === 'number') return isFinite(val) ? val : 0
    if (val === undefined || val === null || String(val).trim() === '') return 0
    const clean = String(val).replace(/[^0-9.-]/g, '')
    const num = parseFloat(clean)
    return isNaN(num) ? 0 : num
  }

  const isClosed = (t: Trade): boolean =>
    String(t.status || '').toLowerCase().trim() === 'closed'

  const calculateProfitFactor = (trades: Trade[]): number => {
    const closedTrades = trades.filter(isClosed)
    let grossProfit = 0
    let grossLoss = 0

    closedTrades.forEach(t => {
      const pnl = parseNumber(t.pnl)
      if (pnl > 0) grossProfit += pnl
      else grossLoss += Math.abs(pnl)
    })

    if (grossLoss === 0) return grossProfit > 0 ? Infinity : 0
    return Number((grossProfit / grossLoss).toFixed(2))
  }

  const calculateWinRate = (trades: Trade[]): number => {
    const closedTrades = trades.filter(isClosed)
    if (closedTrades.length === 0) return 0

    const wins = closedTrades.filter(t => parseNumber(t.pnl) > 0).length
    return Number(((wins / closedTrades.length) * 100).toFixed(2))
  }

  const calculateExpectancy = (trades: Trade[]): number => {
    const closedTrades = trades.filter(isClosed)
    if (closedTrades.length === 0) return 0

    const wins = closedTrades.filter(t => parseNumber(t.pnl) > 0)
    const losses = closedTrades.filter(t => parseNumber(t.pnl) <= 0)

    const avgWin = wins.length > 0
      ? wins.reduce((sum, t) => sum + parseNumber(t.pnl), 0) / wins.length
      : 0

    const avgLoss = losses.length > 0
      ? Math.abs(losses.reduce((sum, t) => sum + parseNumber(t.pnl), 0)) / losses.length
      : 0

    const winRate = wins.length / closedTrades.length
    const lossRate = losses.length / closedTrades.length

    return Number(((avgWin * winRate) - (avgLoss * lossRate)).toFixed(2))
  }

  const calculateAverageRMultiple = (trades: Trade[]): number => {
    const closedTrades = trades.filter(isClosed)
    if (closedTrades.length === 0) return 0

    let totalR = 0
    let count = 0

    closedTrades.forEach(t => {
      const pnl = parseNumber(t.pnl)
      const risk = parseNumber(t.risk)
      if (risk > 0) {
        totalR += pnl / risk
        count++
      }
    })

    if (count === 0) return 0
    return Number((totalR / count).toFixed(2))
  }

  const calculateAverageHoldingTime = (trades: Trade[]): { wins: number; losses: number } => {
    const closedTrades = trades.filter(isClosed)
    const wins = closedTrades.filter(t => parseNumber(t.pnl) > 0)
    const losses = closedTrades.filter(t => parseNumber(t.pnl) <= 0)

    const getDurationMs = (t: Trade) => {
      const startVal = t.createdAt || t.date
      const endVal = t.exitDate
      if (!startVal || !endVal) return 0

      const start = new Date(startVal).getTime()
      const end = new Date(endVal).getTime()
      if (isNaN(start) || isNaN(end)) return 0
      return Math.abs(end - start)
    }

    const avgWinTime = wins.length > 0
      ? wins.reduce((sum, t) => sum + getDurationMs(t), 0) / wins.length
      : 0

    const avgLossTime = losses.length > 0
      ? losses.reduce((sum, t) => sum + getDurationMs(t), 0) / losses.length
      : 0

    return {
      wins: Math.round(avgWinTime),
      losses: Math.round(avgLossTime),
    }
  }

  const calculateMaxConsecutiveLosses = (trades: Trade[]): number => {
    const closedTrades = trades
      .filter(isClosed)
      .sort((a, b) => new Date(a.date || a.createdAt).getTime() - new Date(b.date || b.createdAt).getTime())

    let maxStreak = 0
    let currentStreak = 0

    closedTrades.forEach(t => {
      if (parseNumber(t.pnl) <= 0) {
        currentStreak++
        if (currentStreak > maxStreak) maxStreak = currentStreak
      } else {
        currentStreak = 0
      }
    })

    return maxStreak
  }

  const calculateMaxDrawdown = (equityCurve: { equity: number }[]): number => {
    if (equityCurve.length === 0) return 0

    let maxEquity = -Infinity
    let maxDD = 0

    equityCurve.forEach(point => {
      if (point.equity > maxEquity) maxEquity = point.equity
      if (maxEquity > 0) {
        const dd = (maxEquity - point.equity) / maxEquity
        if (dd > maxDD) maxDD = dd
      }
    })

    return Number((maxDD * 100).toFixed(2))
  }

  const calculateBehavioralStats = (trades: Trade[]) => {
    const closedTrades = trades.filter(isClosed)
    if (closedTrades.length === 0) {
      return {
        executionRate: 0,
        mentalDistribution: { Untagged: 0 } as Record<string, number>,
        emotionFrequency: {} as Record<string, number>,
        tacticalCategoryDistribution: { Untagged: 0 } as Record<string, number>,
        tacticalSkillFrequency: {} as Record<string, number>,
      }
    }

    const rulesFollowedCount = closedTrades.filter(t => t.rulesFollowed === true).length
    const executionRate = (rulesFollowedCount / closedTrades.length) * 100

    const mentalDistribution: Record<string, number> = {}
    const emotionFrequency: Record<string, number> = {}
    const tacticalCategoryDistribution: Record<string, number> = {}
    const tacticalSkillFrequency: Record<string, number> = {}

    closedTrades.forEach(t => {
      const mentalLabel = t.mentalCategory?.trim() || 'Untagged'
      mentalDistribution[mentalLabel] = (mentalDistribution[mentalLabel] || 0) + 1

      const emotions = t.mentalGame?.length ? t.mentalGame : (t.tags?.Emotions || [])
      emotions.forEach(e => {
        const trimmed = e.trim()
        if (trimmed) emotionFrequency[trimmed] = (emotionFrequency[trimmed] || 0) + 1
      })

      const tacticalLabel = t.tacticalCategory?.trim() || 'Untagged'
      tacticalCategoryDistribution[tacticalLabel] = (tacticalCategoryDistribution[tacticalLabel] || 0) + 1

      ;(t.tacticalSkill || []).forEach(skill => {
        const trimmed = skill.trim()
        if (trimmed) tacticalSkillFrequency[trimmed] = (tacticalSkillFrequency[trimmed] || 0) + 1
      })
    })

    return {
      executionRate: Number(executionRate.toFixed(1)),
      mentalDistribution,
      emotionFrequency,
      tacticalCategoryDistribution,
      tacticalSkillFrequency,
    }
  }

  const fetchRiskData = async (initialBalance: number = 0, riskPerTrade: number = 0.02) => {
    return await $fetch('/api/analytics/risk', {
      query: { initialBalance, riskPerTrade },
    })
  }

  const filterTradesByTimeframe = (trades: Trade[], timeframe: 'All Time' | { start?: Date | null; end?: Date | null }) => {
    if (timeframe === 'All Time') return trades

    return trades.filter(t => {
      const dateVal = t.date || t.createdAt
      if (!dateVal) return false

      const tradeDate = new Date(dateVal).getTime()
      if (isNaN(tradeDate)) return false

      const start = timeframe.start ? new Date(timeframe.start).getTime() : -Infinity
      const end = timeframe.end ? new Date(timeframe.end).setHours(23, 59, 59, 999) : Infinity

      return tradeDate >= start && tradeDate <= end
    })
  }

  const getPairStats = (trades: Trade[], pair: string, timeframe: 'All Time' | { start?: Date | null; end?: Date | null } = 'All Time') => {
    const timeFiltered = filterTradesByTimeframe(trades, timeframe)
    const closedTrades = timeFiltered.filter(t => t.pair === pair && isClosed(t))

    if (closedTrades.length === 0) return { winRate: 0, pnl: 0, count: 0 }

    let wins = 0
    let totalPnl = 0

    closedTrades.forEach(t => {
      const pnl = parseNumber(t.pnl)
      totalPnl += pnl
      if (pnl > 0) wins++
    })

    return {
      winRate: Number(((wins / closedTrades.length) * 100).toFixed(2)),
      pnl: Number(totalPnl.toFixed(2)),
      count: closedTrades.length,
    }
  }

  const getTopProfitablePairs = (trades: Trade[], timeframe: 'All Time' | { start?: Date | null; end?: Date | null } = 'All Time', limit = 10) => {
    const timeFiltered = filterTradesByTimeframe(trades, timeframe)
    const closedTrades = timeFiltered.filter(isClosed)
    if (closedTrades.length === 0) return []

    const pairData: Record<string, { pnl: number; count: number }> = {}

    closedTrades.forEach(t => {
      const pairStr = t.pair || 'Unknown'
      const pnl = parseNumber(t.pnl)
      if (!pairData[pairStr]) {
        pairData[pairStr] = { pnl: 0, count: 0 }
      }
      pairData[pairStr].pnl += pnl
      pairData[pairStr].count++
    })

    return Object.entries(pairData)
      .map(([pair, data]) => ({
        pair,
        pnl: Number(data.pnl.toFixed(2)),
        count: data.count,
      }))
      .sort((a, b) => b.pnl - a.pnl)
      .slice(0, limit)
  }

  return {
    calculateProfitFactor,
    calculateWinRate,
    calculateExpectancy,
    calculateAverageRMultiple,
    calculateAverageHoldingTime,
    calculateMaxConsecutiveLosses,
    calculateMaxDrawdown,
    calculateBehavioralStats,
    fetchRiskData,
    filterTradesByTimeframe,
    getPairStats,
    getTopProfitablePairs,
    parseNumber,
    isClosed,
  }
}
