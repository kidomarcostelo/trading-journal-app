import { describe, it, expect } from 'vitest'
import type { Trade } from '~/types'
import { buildCreatedTrade } from '~/server/repositories/tradeSchema'
import { calculateRiskOfRuin, generateEquityCurve } from '~/utils/analytics'

describe('Analytics Risk Logic', () => {
  describe('calculateRiskOfRuin (unit-consistent scaling)', () => {
    it('calculates near-zero ruin for profitable positive-edge trading with 2% risk and $10k capital', () => {
      // Initial $10,000, 2% risk = $200/trade, W = 0.6, avgWin = $250, avgLoss = $150 -> dollarEdge = $90
      const ruin = calculateRiskOfRuin(0.6, 0.02, 90, 10000)
      expect(ruin).toBeGreaterThanOrEqual(0)
      expect(ruin).toBeLessThan(0.01) // Must NOT collapse to ~1.0 due to dollar-vs-fraction mismatch!
    })

    it('increases risk of ruin monotonically when riskPerTrade increases or edge weakens', () => {
      const lowRisk = calculateRiskOfRuin(0.55, 0.02, 20, 10000)
      const highRisk = calculateRiskOfRuin(0.55, 0.25, 20, 10000)
      expect(highRisk).toBeGreaterThan(lowRisk)

      const strongerEdge = calculateRiskOfRuin(0.55, 0.1, 100, 10000)
      const weakerEdge = calculateRiskOfRuin(0.55, 0.1, 10, 10000)
      expect(weakerEdge).toBeGreaterThan(strongerEdge)
    })

    it('calculates 0 risk when win rate is 100% with positive edge', () => {
      expect(calculateRiskOfRuin(1.0, 0.02, 200, 10000)).toBeCloseTo(0)
    })

    it('returns 1 (100% ruin) when edge <= 0, win rate is 0, or risk <= 0', () => {
      expect(calculateRiskOfRuin(0.5, 0.02, -50, 10000)).toBe(1)
      expect(calculateRiskOfRuin(0.5, 0.02, 0, 10000)).toBe(1)
      expect(calculateRiskOfRuin(0, 0.02, -100, 10000)).toBe(1)
      expect(calculateRiskOfRuin(0.5, 0, 50, 10000)).toBe(1)
    })
  })

  describe('generateEquityCurve', () => {
    it('returns initial balance point when no closed trades exist', () => {
      expect(generateEquityCurve([], 1000)).toEqual([{ date: 'Initial', equity: 1000 }])
    })

    it('accumulates equity chronologically using exitDate or entry date/createdAt across canonical closed trades', () => {
      const trades: Trade[] = [
        buildCreatedTrade({ createdAt: '2023-01-02', date: '2023-01-02', pnl: -100, status: 'closed' }, '2'),
        buildCreatedTrade({ createdAt: '2023-01-01', date: '2023-01-01', pnl: 200, status: 'Closed' }, '1'),
        buildCreatedTrade({ createdAt: '2023-01-03', date: '2023-01-03', pnl: 50, status: 'Open' }, '3'),
      ]

      const curve = generateEquityCurve(trades, 1000)

      expect(curve).toEqual([
        { date: 'Initial', equity: 1000 },
        { date: '2023-01-01', equity: 1200 },
        { date: '2023-01-02', equity: 1100 },
      ])
    })
  })
})
