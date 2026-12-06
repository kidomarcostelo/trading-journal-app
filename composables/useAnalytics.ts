import {
  buildDailyHeatmapSeries,
  calculateAverageHoldingTime,
  calculateAverageRMultiple,
  calculateBehavioralStats,
  calculateExpectancy,
  calculateMaxConsecutiveLosses,
  calculateMaxDrawdown,
  calculateProfitFactor,
  calculateRiskOfRuin,
  calculateRiskOverview,
  calculateSummaryMetrics,
  calculateWinRate,
  filterTradesByTimeframe,
  generateEquityCurve,
  getPairStats,
  getTopProfitablePairs,
  isClosedTrade,
  parseNumber,
} from '~/utils/analytics'

/**
 * Pure Analytics composable delegating directly to canonical in-process analytics calculations.
 */
export const useAnalytics = () => ({
  calculateProfitFactor,
  calculateWinRate,
  calculateExpectancy,
  calculateAverageRMultiple,
  calculateAverageHoldingTime,
  calculateMaxConsecutiveLosses,
  calculateMaxDrawdown,
  calculateRiskOfRuin,
  calculateRiskOverview,
  calculateSummaryMetrics,
  calculateBehavioralStats,
  generateEquityCurve,
  buildDailyHeatmapSeries,
  filterTradesByTimeframe,
  getPairStats,
  getTopProfitablePairs,
  parseNumber,
  isClosed: isClosedTrade,
})
