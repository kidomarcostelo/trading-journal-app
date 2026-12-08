import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  createYahooMarketDataAdapter,
  getHistoricalHighLow,
  normalizeMarketSymbol,
} from '../../../server/utils/marketData'

const { historicalMock } = vi.hoisted(() => ({
  historicalMock: vi.fn(),
}))

// Mock yahoo-finance2
vi.mock('yahoo-finance2', () => ({
  default: {
    historical: historicalMock,
  },
}))

describe('normalizeMarketSymbol', () => {
  it('normalizes crypto, forex, and equity pairs to Yahoo Finance tickers', () => {
    expect(normalizeMarketSymbol('BTC/USD')).toBe('BTC-USD')
    expect(normalizeMarketSymbol('btc/usdt')).toBe('BTC-USD')
    expect(normalizeMarketSymbol('SOL/USDC')).toBe('SOL-USD')
    expect(normalizeMarketSymbol('BTCUSDT')).toBe('BTC-USD')
    expect(normalizeMarketSymbol('EUR/USD')).toBe('EURUSD=X')
    expect(normalizeMarketSymbol('usd/jpy')).toBe('USDJPY=X')
    expect(normalizeMarketSymbol('GBPUSD')).toBe('GBPUSD=X')
    expect(normalizeMarketSymbol('aapl')).toBe('AAPL')
    expect(normalizeMarketSymbol('BTC-USD')).toBe('BTC-USD')
    expect(normalizeMarketSymbol('EURUSD=X')).toBe('EURUSD=X')
  })
})

describe('marketData utility', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('supports injecting a custom historical fetcher via createYahooMarketDataAdapter', async () => {
    const fetcher = vi.fn().mockResolvedValue([
      { date: new Date('2023-01-01'), high: 25000, low: 22000 },
      { date: new Date('2023-01-02'), high: 26500, low: 23000 },
    ])
    const adapter = createYahooMarketDataAdapter(fetcher)

    const result = await adapter.getHistoricalHighLow('BTC/USDT', '2023-01-01', '2023-01-02')

    expect(result).toEqual({ high: 26500, low: 22000 })
    expect(fetcher).toHaveBeenCalledWith(
      'BTC-USD',
      expect.objectContaining({ interval: '1d' })
    )
  })

  it('should fetch historical high and low for a symbol within a date range', async () => {
    const mockData = [
      { date: new Date('2023-01-01'), high: 110, low: 90 },
      { date: new Date('2023-01-02'), high: 120, low: 100 },
      { date: new Date('2023-01-03'), high: 115, low: 95 }
    ]
    
    historicalMock.mockResolvedValue(mockData)

    const symbol = 'BTC-USD'
    const start = '2023-01-01'
    const end = '2023-01-03'
    
    const result = await getHistoricalHighLow(symbol, start, end)
    
    expect(result).toEqual({
      high: 120,
      low: 90
    })
    expect(historicalMock).toHaveBeenCalledWith(symbol, expect.objectContaining({
      interval: '1d'
    }))
  })

  it('should throw an error if no data is returned', async () => {
    historicalMock.mockResolvedValue([])

    await expect(getHistoricalHighLow('XYZ', '2023-01-01', '2023-01-03'))
      .rejects.toThrow('No historical data found for symbol: XYZ')
  })

  it('should handle API errors gracefully', async () => {
    historicalMock.mockRejectedValue(new Error('Network Error'))

    await expect(getHistoricalHighLow('BTC-USD', '2023-01-01', '2023-01-03'))
      .rejects.toThrow('Network Error')
  })
})
