import type { Trade } from '~/types'

export type AnalyticsTimeframe = 'All Time' | { start?: Date | null; end?: Date | null }

export interface EquityCurvePoint {
  date: string
  equity: number
}

export interface BehavioralStats {
  executionRate: number
  mentalDistribution: Record<string, number>
  emotionFrequency: Record<string, number>
  tacticalCategoryDistribution: Record<string, number>
  tacticalSkillFrequency: Record<string, number>
}

export interface RiskOverview {
  riskOfRuin: number
  maxDrawdown: number
  maxConsecutiveLosses: number
  equityCurve: EquityCurvePoint[]
  metrics: {
    winRate: number
    edge: number
    riskPerTrade: number
    avgWin: number
    avgLoss: number
    initialBalance: number
  }
}

export interface SummaryMetrics {
  closedCount: number
  winsCount: number
  lossesCount: number
  totalPnL: number
  profitFactor: number
  winRate: number
  expectancy: number
  averageRMultiple: number
  holdingTime: { wins: number; losses: number }
  behavioral: BehavioralStats
}

export interface PairStats {
  winRate: number
  pnl: number
  count: number
}

export interface TopPairStat {
  pair: string
  pnl: number
  count: number
}

export interface HeatmapDaySeries {
  name: string
  data: { x: string; y: number }[]
}

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

export function parseNumber(val: unknown): number {
  if (typeof val === 'number') return isFinite(val) ? val : 0
  if (val === undefined || val === null || String(val).trim() === '') return 0
  const clean = String(val).replace(/[^0-9.-]/g, '')
  const num = parseFloat(clean)
  return isNaN(num) ? 0 : num
}

export function isClosedTrade(trade: Pick<Trade, 'status'>): boolean {
  return String(trade.status || '').toLowerCase().trim() === 'closed'
}

export function parseCalendarDate(val?: string): Date | null {
  if (!val) return null
  const trimmed = val.trim()
  if (!trimmed) return null
  const dayOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (dayOnly) {
    return new Date(Number(dayOnly[1]), Number(dayOnly[2]) - 1, Number(dayOnly[3]))
  }
  const isoDayPrefix = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})T/)
  if (isoDayPrefix && trimmed.endsWith('T00:00:00.000Z')) {
    return new Date(Number(isoDayPrefix[1]), Number(isoDayPrefix[2]) - 1, Number(isoDayPrefix[3]))
  }
  const parsed = new Date(trimmed)
  return isNaN(parsed.getTime()) ? null : parsed
}

function getRealizedDateString(trade: Trade): string {
  return String(trade.exitDate || trade.date || trade.createdAt || '').trim()
}

function getTradeSortTimestamp(trade: Trade): number {
  const parsed = parseCalendarDate(getRealizedDateString(trade))
  return parsed ? parsed.getTime() : 0
}

export function calculateProfitFactor(trades: Trade[]): number {
  const closedTrades = trades.filter(isClosedTrade)
  let grossProfit = 0
  let grossLoss = 0

  for (const trade of closedTrades) {
    const pnl = parseNumber(trade.pnl)
    if (pnl > 0) grossProfit += pnl
    else grossLoss += Math.abs(pnl)
  }

  if (grossLoss === 0) return grossProfit > 0 ? Infinity : 0
  return Number((grossProfit / grossLoss).toFixed(2))
}

export function calculateWinRate(trades: Trade[]): number {
  const closedTrades = trades.filter(isClosedTrade)
  if (closedTrades.length === 0) return 0

  const wins = closedTrades.filter(t => parseNumber(t.pnl) > 0).length
  return Number(((wins / closedTrades.length) * 100).toFixed(2))
}

interface ExpectancyStats {
  winRate: number
  avgWin: number
  avgLoss: number
  expectancy: number
  winsCount: number
  lossesCount: number
}

function computeClosedExpectancyStats(closedTrades: Trade[]): ExpectancyStats {
  if (closedTrades.length === 0) {
    return {
      winRate: 0,
      avgWin: 0,
      avgLoss: 0,
      expectancy: 0,
      winsCount: 0,
      lossesCount: 0,
    }
  }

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

  return {
    winRate,
    avgWin,
    avgLoss,
    expectancy: Number(((avgWin * winRate) - (avgLoss * lossRate)).toFixed(2)),
    winsCount: wins.length,
    lossesCount: losses.length,
  }
}

export function calculateExpectancy(trades: Trade[]): number {
  return computeClosedExpectancyStats(trades.filter(isClosedTrade)).expectancy
}

export function calculateAverageRMultiple(trades: Trade[]): number {
  const closedTrades = trades.filter(isClosedTrade)
  if (closedTrades.length === 0) return 0

  let totalR = 0
  let count = 0

  for (const trade of closedTrades) {
    const pnl = parseNumber(trade.pnl)
    const risk = parseNumber(trade.risk)
    if (risk > 0) {
      totalR += pnl / risk
      count++
    }
  }

  if (count === 0) return 0
  return Number((totalR / count).toFixed(2))
}

function getDurationMs(t: Trade): number {
  const startVal = t.createdAt || t.date
  const endVal = t.exitDate
  if (!startVal || !endVal) return 0

  const start = parseCalendarDate(startVal)
  const end = parseCalendarDate(endVal)
  if (!start || !end) return 0
  return Math.abs(end.getTime() - start.getTime())
}

export function calculateAverageHoldingTime(trades: Trade[]): { wins: number; losses: number } {
  const closedTrades = trades.filter(isClosedTrade)
  const wins = closedTrades.filter(t => parseNumber(t.pnl) > 0)
  const losses = closedTrades.filter(t => parseNumber(t.pnl) <= 0)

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

export function calculateMaxConsecutiveLosses(trades: Trade[]): number {
  const closedTrades = trades
    .filter(isClosedTrade)
    .sort((a, b) => getTradeSortTimestamp(a) - getTradeSortTimestamp(b))

  let maxStreak = 0
  let currentStreak = 0

  for (const trade of closedTrades) {
    if (parseNumber(trade.pnl) <= 0) {
      currentStreak++
      if (currentStreak > maxStreak) maxStreak = currentStreak
    } else {
      currentStreak = 0
    }
  }

  return maxStreak
}

export function calculateMaxDrawdown(equityCurve: { equity: number }[]): number {
  if (equityCurve.length === 0) return 0

  let maxEquity = -Infinity
  let maxDD = 0

  for (const point of equityCurve) {
    if (point.equity > maxEquity) maxEquity = point.equity
    if (maxEquity > 0) {
      const dd = (maxEquity - point.equity) / maxEquity
      if (dd > maxDD) maxDD = dd
    }
  }

  return Number((maxDD * 100).toFixed(2))
}

/**
 * Unit-consistent Risk of Ruin calculation: normalizes dollar edge against dollar risk
 * per trade (`initialBalance * riskPerTrade`) so fractional risk and dollar expectancy
 * operate in the same risk-unit scale.
 */
export function calculateRiskOfRuin(
  winRate: number,
  riskPerTrade: number,
  dollarEdge: number,
  initialBalance = 10000,
  avgLoss = 0
): number {
  if (!isFinite(winRate) || winRate <= 0) return 1
  if (!isFinite(dollarEdge) || dollarEdge <= 0) return 1
  if (!isFinite(riskPerTrade) || riskPerTrade <= 0) return 1
  if (winRate >= 1) return 0

  const riskDollars = initialBalance > 0
    ? initialBalance * riskPerTrade
    : avgLoss > 0
      ? avgLoss
      : 1

  const capitalUnits = 1 / riskPerTrade
  const edgePerRiskUnit = dollarEdge / riskDollars
  const boundedAdvantage = Math.min(Math.max(edgePerRiskUnit, 0), 0.999999)

  const base = (1 - boundedAdvantage) / (1 + boundedAdvantage)
  const risk = Math.pow(base, capitalUnits)

  if (!isFinite(risk) || isNaN(risk)) return 1
  return Math.max(0, Math.min(risk, 1))
}

export function generateEquityCurve(trades: Trade[], initialBalance = 10000): EquityCurvePoint[] {
  const curve: EquityCurvePoint[] = [{ date: 'Initial', equity: initialBalance }]

  const closedTrades = trades
    .filter(trade => isClosedTrade(trade) && getRealizedDateString(trade) !== '')
    .sort((a, b) => getTradeSortTimestamp(a) - getTradeSortTimestamp(b))

  let currentEquity = initialBalance
  for (const trade of closedTrades) {
    currentEquity += parseNumber(trade.pnl)
    curve.push({
      date: getRealizedDateString(trade),
      equity: currentEquity,
    })
  }

  return curve
}

export function calculateRiskOverview(
  trades: Trade[],
  initialBalance = 10000,
  riskPerTrade = 0.02
): RiskOverview {
  const closedTrades = trades.filter(isClosedTrade)
  const { winRate, avgWin, avgLoss, expectancy } = computeClosedExpectancyStats(closedTrades)

  const riskOfRuin = closedTrades.length === 0
    ? 0
    : calculateRiskOfRuin(winRate, riskPerTrade, expectancy, initialBalance, avgLoss)
  const equityCurve = generateEquityCurve(closedTrades, initialBalance)
  const maxDrawdown = calculateMaxDrawdown(equityCurve)
  const maxConsecutiveLosses = calculateMaxConsecutiveLosses(closedTrades)

  return {
    riskOfRuin,
    maxDrawdown,
    maxConsecutiveLosses,
    equityCurve,
    metrics: {
      winRate,
      edge: expectancy,
      riskPerTrade,
      avgWin,
      avgLoss,
      initialBalance,
    },
  }
}

function incrementCount(counts: Record<string, number>, rawKey: string | undefined, fallback?: string): void {
  const key = rawKey?.trim() || fallback
  if (key) {
    counts[key] = (counts[key] || 0) + 1
  }
}

export function calculateBehavioralStats(trades: Trade[]): BehavioralStats {
  const closedTrades = trades.filter(isClosedTrade)
  if (closedTrades.length === 0) {
    return {
      executionRate: 0,
      mentalDistribution: { Untagged: 0 },
      emotionFrequency: {},
      tacticalCategoryDistribution: { Untagged: 0 },
      tacticalSkillFrequency: {},
    }
  }

  const rulesFollowedCount = closedTrades.filter(t => t.rulesFollowed === true).length
  const executionRate = (rulesFollowedCount / closedTrades.length) * 100

  const mentalDistribution: Record<string, number> = {}
  const emotionFrequency: Record<string, number> = {}
  const tacticalCategoryDistribution: Record<string, number> = {}
  const tacticalSkillFrequency: Record<string, number> = {}

  for (const trade of closedTrades) {
    incrementCount(mentalDistribution, trade.mentalCategory, 'Untagged')

    const emotions = trade.mentalGame?.length ? trade.mentalGame : (trade.tags?.Emotions || [])
    for (const emotion of emotions) {
      incrementCount(emotionFrequency, emotion)
    }

    incrementCount(tacticalCategoryDistribution, trade.tacticalCategory, 'Untagged')

    for (const skill of trade.tacticalSkill || []) {
      incrementCount(tacticalSkillFrequency, skill)
    }
  }

  return {
    executionRate: Number(executionRate.toFixed(1)),
    mentalDistribution,
    emotionFrequency,
    tacticalCategoryDistribution,
    tacticalSkillFrequency,
  }
}

export function calculateSummaryMetrics(trades: Trade[]): SummaryMetrics {
  const closedTrades = trades.filter(isClosedTrade)
  const { winsCount, lossesCount, expectancy } = computeClosedExpectancyStats(closedTrades)
  const totalPnL = Number(
    closedTrades.reduce((sum, t) => sum + parseNumber(t.pnl), 0).toFixed(2)
  )

  return {
    closedCount: closedTrades.length,
    winsCount,
    lossesCount,
    totalPnL,
    profitFactor: calculateProfitFactor(closedTrades),
    winRate: calculateWinRate(closedTrades),
    expectancy,
    averageRMultiple: calculateAverageRMultiple(closedTrades),
    holdingTime: calculateAverageHoldingTime(closedTrades),
    behavioral: calculateBehavioralStats(closedTrades),
  }
}

export function buildDailyHeatmapSeries(trades: Trade[]): HeatmapDaySeries[] {
  const dailyPnL: Record<string, number> = {}

  for (const trade of trades) {
    if (!isClosedTrade(trade)) continue
    const date = parseCalendarDate(getRealizedDateString(trade))
    if (!date) continue

    const dayName = WEEKDAY_NAMES[date.getDay()]
    dailyPnL[dayName] = (dailyPnL[dayName] || 0) + parseNumber(trade.pnl)
  }

  return WEEKDAY_NAMES.map(day => ({
    name: day,
    data: [{ x: 'PnL', y: Math.round(dailyPnL[day] || 0) }],
  }))
}

function normalizeBoundaryDate(value: Date | string, isEnd: boolean): Date | null {
  if (typeof value === 'string') {
    const parsed = parseCalendarDate(value)
    if (!parsed) return null
    if (isEnd) parsed.setHours(23, 59, 59, 999)
    return parsed
  }

  const d = new Date(value.getTime())
  if (isNaN(d.getTime())) return null

  const isUtcMidnight =
    d.getUTCHours() === 0 &&
    d.getUTCMinutes() === 0 &&
    d.getUTCSeconds() === 0 &&
    d.getUTCMilliseconds() === 0

  const normalized = isUtcMidnight
    ? new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
    : d

  if (isEnd) {
    normalized.setHours(23, 59, 59, 999)
  }
  return normalized
}

export function filterTradesByTimeframe(trades: Trade[], timeframe: AnalyticsTimeframe): Trade[] {
  if (timeframe === 'All Time') return trades

  const startDate = timeframe.start ? normalizeBoundaryDate(timeframe.start, false) : null
  const endDate = timeframe.end ? normalizeBoundaryDate(timeframe.end, true) : null
  const startMs = startDate ? startDate.getTime() : -Infinity
  const endMs = endDate ? endDate.getTime() : Infinity

  return trades.filter(trade => {
    const dateVal = trade.date || trade.createdAt
    const parsed = parseCalendarDate(dateVal)
    if (!parsed) return false

    const tradeMs = parsed.getTime()
    return tradeMs >= startMs && tradeMs <= endMs
  })
}

export function getPairStats(
  trades: Trade[],
  pair: string,
  timeframe: AnalyticsTimeframe = 'All Time'
): PairStats {
  const timeFiltered = filterTradesByTimeframe(trades, timeframe)
  const closedTrades = timeFiltered.filter(t => t.pair === pair && isClosedTrade(t))

  if (closedTrades.length === 0) return { winRate: 0, pnl: 0, count: 0 }

  let wins = 0
  let totalPnl = 0

  for (const trade of closedTrades) {
    const pnl = parseNumber(trade.pnl)
    totalPnl += pnl
    if (pnl > 0) wins++
  }

  return {
    winRate: Number(((wins / closedTrades.length) * 100).toFixed(2)),
    pnl: Number(totalPnl.toFixed(2)),
    count: closedTrades.length,
  }
}

export function getTopProfitablePairs(
  trades: Trade[],
  timeframe: AnalyticsTimeframe = 'All Time',
  limit = 10
): TopPairStat[] {
  const timeFiltered = filterTradesByTimeframe(trades, timeframe)
  const closedTrades = timeFiltered.filter(isClosedTrade)
  if (closedTrades.length === 0) return []

  const pairData: Record<string, { pnl: number; count: number }> = {}

  for (const trade of closedTrades) {
    const pairStr = trade.pair || 'Unknown'
    const pnl = parseNumber(trade.pnl)
    if (!pairData[pairStr]) {
      pairData[pairStr] = { pnl: 0, count: 0 }
    }
    pairData[pairStr].pnl += pnl
    pairData[pairStr].count++
  }

  return Object.entries(pairData)
    .map(([pair, data]) => ({
      pair,
      pnl: Number(data.pnl.toFixed(2)),
      count: data.count,
    }))
    .sort((a, b) => b.pnl - a.pnl)
    .slice(0, limit)
}
