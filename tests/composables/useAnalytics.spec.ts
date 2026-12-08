import { describe, it, expect } from 'vitest'
import { useAnalytics } from '../../composables/useAnalytics'
import type { Trade } from '../../types'

describe('useAnalytics', () => {
  const { 
    calculateProfitFactor, 
    calculateWinRate, 
    calculateExpectancy, 
    calculateAverageRMultiple,
    calculateAverageHoldingTime,
    calculateMaxDrawdown,
    calculateMaxConsecutiveLosses,
    filterTradesByTimeframe,
    getPairStats,
    getTopProfitablePairs
  } = useAnalytics()

  const baseTrade = {
    beforePictures: [] as string[],
    afterPictures: [] as string[],
    checklistRulesChecked: [] as string[],
    mentalGame: [] as string[],
    tacticalSkill: [] as string[],
    tags: {},
    customFields: {},
  }

  const mockTrades: Trade[] = [
    { ...baseTrade, id: '1', status: 'Closed', pnl: 100, entryPrice: 100, exitPrice: 110, size: 10, createdAt: '2024-01-01T00:00:00.000Z', exitDate: '2024-01-02T00:00:00.000Z', risk: 50 }, // 1d = 86400000ms
    { ...baseTrade, id: '2', status: 'Closed', pnl: -50, entryPrice: 100, exitPrice: 95, size: 10, createdAt: '2024-01-01T00:00:00.000Z', exitDate: '2024-01-02T00:00:00.000Z', risk: 50 }, // 1d = 86400000ms
    { ...baseTrade, id: '3', status: 'Closed', pnl: 200, entryPrice: 100, exitPrice: 120, size: 10, createdAt: '2024-01-01T00:00:00.000Z', exitDate: '2024-01-03T00:00:00.000Z', risk: 50 }, // 2d = 172800000ms
    { ...baseTrade, id: '4', status: 'Open', pnl: 0, createdAt: '2024-01-01T00:00:00.000Z', exitDate: '', risk: 50 }, // Open
    { ...baseTrade, id: '5', status: 'Closed', pnl: -100, entryPrice: 100, exitPrice: 90, size: 10, createdAt: '2024-01-01T00:00:00.000Z', exitDate: '2024-01-04T00:00:00.000Z', risk: 50 }, // 3d = 259200000ms
  ]

  it('calculates Profit Factor correctly', () => {
    expect(calculateProfitFactor(mockTrades)).toBe(2.0)
  })

  it('calculates Win Rate correctly', () => {
    expect(calculateWinRate(mockTrades)).toBe(50)
  })

  it('calculates Expectancy correctly', () => {
    expect(calculateExpectancy(mockTrades)).toBe(37.5)
  })

  it('calculates Average R-Multiple correctly', () => {
    expect(calculateAverageRMultiple(mockTrades)).toBe(0.75)
  })

  it('calculates Average Holding Time correctly', () => {
    // Wins: Trade 1 (1d), Trade 3 (2d) -> Avg 1.5d = 129600000ms
    // Losses: Trade 2 (1d), Trade 5 (3d) -> Avg 2d = 172800000ms
    const result = calculateAverageHoldingTime(mockTrades)
    expect(result.wins).toBe(129600000)
    expect(result.losses).toBe(172800000)
  })

  it('calculates Max Consecutive Losses correctly', () => {
    expect(calculateMaxConsecutiveLosses(mockTrades)).toBe(1)

    const streakTrades: Trade[] = [
      { ...baseTrade, id: '1', status: 'Closed', pnl: -100, createdAt: '2024-01-01', exitDate: '2024-01-02' },
      { ...baseTrade, id: '2', status: 'Closed', pnl: -50, createdAt: '2024-01-02', exitDate: '2024-01-03' },
      { ...baseTrade, id: '3', status: 'Closed', pnl: 100, createdAt: '2024-01-03', exitDate: '2024-01-04' },
      { ...baseTrade, id: '4', status: 'Closed', pnl: -20, createdAt: '2024-01-04', exitDate: '2024-01-05' },
      { ...baseTrade, id: '5', status: 'Closed', pnl: -10, createdAt: '2024-01-05', exitDate: '2024-01-06' },
      { ...baseTrade, id: '6', status: 'Closed', pnl: -30, createdAt: '2024-01-06', exitDate: '2024-01-07' },
    ]
    expect(calculateMaxConsecutiveLosses(streakTrades)).toBe(3)
  })

  it('calculates Max Drawdown correctly', () => {
    const equityCurve = [
      { date: 'Initial', equity: 1000 },
      { date: '1', equity: 1100 },
      { date: '2', equity: 1050 },
      { date: '3', equity: 1250 },
      { date: '4', equity: 1150 },
    ]
    expect(calculateMaxDrawdown(equityCurve)).toBe(8)
  })
  it('filters trades by timeframe', () => {
    const timeTrades: Trade[] = [
      { ...baseTrade, id: '1', status: 'Closed', pnl: 100, createdAt: '2024-01-01', date: '2024-01-01' },
      { ...baseTrade, id: '2', status: 'Closed', pnl: 100, createdAt: '2024-02-01', date: '2024-02-01' },
      { ...baseTrade, id: '3', status: 'Closed', pnl: 100, createdAt: '2024-03-01', date: '2024-03-01' },
    ]

    // All Time
    expect(filterTradesByTimeframe(timeTrades, 'All Time').length).toBe(3)

    // Specific Range (Feb only)
    const range = { start: new Date('2024-02-01'), end: new Date('2024-02-28') }
    const filtered = filterTradesByTimeframe(timeTrades, range)
    expect(filtered.length).toBe(1)
    expect(filtered[0].id).toBe('2')
    
    // Start only
    const startOnly = { start: new Date('2024-02-15'), end: null }
    expect(filterTradesByTimeframe(timeTrades, startOnly).length).toBe(1)
  })

  it('calculates pair stats correctly', () => {
    const pairTrades: Trade[] = [
      { ...baseTrade, id: '1', status: 'Closed', pnl: 100, pair: 'BTC/USD', createdAt: '2024-01-01' },
      { ...baseTrade, id: '2', status: 'Closed', pnl: -50, pair: 'BTC/USD', createdAt: '2024-01-02' },
      { ...baseTrade, id: '3', status: 'Closed', pnl: 200, pair: 'ETH/USD', createdAt: '2024-01-03' },
      { ...baseTrade, id: '4', status: 'Open', pnl: 0, pair: 'BTC/USD', createdAt: '2024-01-04' },
    ]

    const btcStats = getPairStats(pairTrades, 'BTC/USD', 'All Time')
    expect(btcStats.winRate).toBe(50) // 1 win, 1 loss (ignoring open)
    expect(btcStats.pnl).toBe(50)
    expect(btcStats.count).toBe(2)

    const ethStats = getPairStats(pairTrades, 'ETH/USD', 'All Time')
    expect(ethStats.winRate).toBe(100)
    expect(ethStats.pnl).toBe(200)
    expect(ethStats.count).toBe(1)
  })

  it('identifies top profitable pairs correctly', () => {
    const pairTrades: Trade[] = [
      { ...baseTrade, id: '1', status: 'Closed', pnl: 100, pair: 'BTC/USD', createdAt: '2024-01-01' },
      { ...baseTrade, id: '2', status: 'Closed', pnl: -50, pair: 'BTC/USD', createdAt: '2024-01-02' },
      { ...baseTrade, id: '3', status: 'Closed', pnl: 200, pair: 'ETH/USD', createdAt: '2024-01-03' },
      { ...baseTrade, id: '4', status: 'Closed', pnl: 300, pair: 'SOL/USD', createdAt: '2024-02-01' },
    ]

    const allTimeTop = getTopProfitablePairs(pairTrades, 'All Time')
    expect(allTimeTop.length).toBe(3)
    expect(allTimeTop[0].pair).toBe('SOL/USD')
    expect(allTimeTop[0].pnl).toBe(300)
    expect(allTimeTop[1].pair).toBe('ETH/USD')
    expect(allTimeTop[1].pnl).toBe(200)

    const janOnlyTop = getTopProfitablePairs(pairTrades, { start: new Date('2024-01-01'), end: new Date('2024-01-31') })
    expect(janOnlyTop.length).toBe(2)
    expect(janOnlyTop[0].pair).toBe('ETH/USD')
    expect(janOnlyTop[0].pnl).toBe(200)
  })

  it('calculates behavioral stats from canonical Trade fields', () => {
    const { calculateBehavioralStats } = useAnalytics()
    const behaviorTrades: Trade[] = [
      {
        ...baseTrade,
        id: '1',
        status: 'Closed',
        createdAt: '2024-01-01',
        rulesFollowed: true,
        mentalCategory: 'A Game',
        mentalGame: ['Calm, Focused', 'Patient'],
        tacticalCategory: 'A Game',
        tacticalSkill: ['Clean entry'],
      },
      {
        ...baseTrade,
        id: '2',
        status: 'Closed',
        createdAt: '2024-01-02',
        rulesFollowed: false,
        tags: { Emotions: ['FOMO'] },
      },
    ]

    const stats = calculateBehavioralStats(behaviorTrades)
    expect(stats.executionRate).toBe(50)
    expect(stats.mentalDistribution).toEqual({ 'A Game': 1, Untagged: 1 })
    expect(stats.emotionFrequency).toEqual({ 'Calm, Focused': 1, Patient: 1, FOMO: 1 })
    expect(stats.tacticalCategoryDistribution).toEqual({ 'A Game': 1, Untagged: 1 })
    expect(stats.tacticalSkillFrequency).toEqual({ 'Clean entry': 1 })
  })

  it('computes unified summary metrics, in-process risk overview, and local-calendar heatmap series on canonical trades', () => {
    const {
      calculateSummaryMetrics,
      calculateRiskOverview,
      buildDailyHeatmapSeries,
    } = useAnalytics()

    // Monday 2024-01-08, Wednesday 2024-01-10, plus Open trade that MUST NOT pollute realized metrics
    const trades: Trade[] = [
      { ...baseTrade, id: '1', status: 'Closed', pnl: 300, risk: 100, date: '2024-01-08', createdAt: '2024-01-08' },
      { ...baseTrade, id: '2', status: 'closed', pnl: -100, risk: 100, date: '2024-01-10', createdAt: '2024-01-10' },
      { ...baseTrade, id: '3', status: 'Open', pnl: 999, risk: 100, date: '2024-01-11', createdAt: '2024-01-11' },
    ]

    const summary = calculateSummaryMetrics(trades)
    expect(summary.closedCount).toBe(2)
    expect(summary.totalPnL).toBe(200)
    expect(summary.winRate).toBe(50)
    expect(summary.profitFactor).toBe(3)
    expect(summary.expectancy).toBe(100)

    const risk = calculateRiskOverview(trades, 10000, 0.02)
    expect(risk.equityCurve).toEqual([
      { date: 'Initial', equity: 10000 },
      { date: '2024-01-08', equity: 10300 },
      { date: '2024-01-10', equity: 10200 },
    ])
    expect(risk.maxDrawdown).toBeCloseTo((100 / 10300) * 100, 1)
    expect(risk.maxConsecutiveLosses).toBe(1)
    expect(risk.riskOfRuin).toBeLessThan(0.05)

    const heatmap = buildDailyHeatmapSeries(trades)
    const mon = heatmap.find(d => d.name === 'Mon')
    const wed = heatmap.find(d => d.name === 'Wed')
    const thu = heatmap.find(d => d.name === 'Thu')
    expect(mon?.data[0].y).toBe(300)
    expect(wed?.data[0].y).toBe(-100)
    expect(thu?.data[0].y).toBe(0) // Open trade excluded!

    // Empty / blank-PnL closed trade consistency
    const emptyRisk = calculateRiskOverview([], 10000, 0.02)
    expect(emptyRisk.riskOfRuin).toBe(0)
    expect(emptyRisk.maxDrawdown).toBe(0)

    const withBlankPnl: Trade[] = [
      { ...baseTrade, id: '1', status: 'Closed', pnl: 100, date: '2024-01-08', createdAt: '2024-01-08' },
      { ...baseTrade, id: '2', status: 'Closed', pnl: undefined, date: '2024-01-09', createdAt: '2024-01-09' },
    ]
    const summaryWithBlank = calculateSummaryMetrics(withBlankPnl)
    const riskWithBlank = calculateRiskOverview(withBlankPnl, 10000, 0.02)
    expect(summaryWithBlank.winRate).toBe(50)
    expect(riskWithBlank.metrics.winRate).toBe(0.5)
    expect(riskWithBlank.equityCurve).toEqual([
      { date: 'Initial', equity: 10000 },
      { date: '2024-01-08', equity: 10100 },
      { date: '2024-01-09', equity: 10100 },
    ])
  })
})
