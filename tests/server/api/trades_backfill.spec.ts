import { describe, it, expect, vi, beforeEach } from 'vitest'
import handler, { runBackfillForRepository } from '~/server/api/trades/backfill.post'
import { createTradeRepository } from '~/server/repositories/tradeRepository'
import { InMemoryTradeAdapter } from '~/server/repositories/inMemoryTradeAdapter'
import type { MarketDataAdapter } from '~/server/utils/marketData'
import * as sessionContextMod from '~/server/session/sessionContext'
import * as repoContextMod from '~/server/repositories/tradeRepositoryContext'
import { H3Event } from 'h3'

const { historicalMock } = vi.hoisted(() => ({
  historicalMock: vi.fn(),
}))

vi.mock('yahoo-finance2', () => ({
  default: {
    historical: historicalMock,
  },
}))

vi.mock('~/server/session/sessionContext', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    resolveSessionContext: vi.fn(),
  }
})

vi.mock('~/server/repositories/tradeRepositoryContext', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    resolveTradeRepositoryForContext: vi.fn(),
  }
})

describe('Trades Backfill API (in-process via SessionContext)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sessionContextMod.resolveSessionContext).mockResolvedValue({
      mode: 'user',
      user: { email: 'trader@gmail.com', isGuest: false },
      activeSpreadsheetId: 'user-sheet-1',
      canPersist: true,
      canUploadMedia: true,
      needsReauth: false,
      toClientContext: vi.fn(),
      getGoogleAuthClient: vi.fn(),
      getGoogleSheetsClient: vi.fn(),
      getJournalManifestStore: vi.fn(),
      resolveActiveSpreadsheetId: async () => 'user-sheet-1',
      setActiveSpreadsheetId: vi.fn(),
    })
  })

  it('calculates MAE/MFE for LONG trades and persists via TradeRepository without $fetch', async () => {
    const adapter = new InMemoryTradeAdapter()
    const repo = createTradeRepository(adapter)
    await repo.create({
      status: 'Closed',
      direction: 'Long',
      pair: 'AAPL',
      date: '2023-01-01',
      exitDate: '2023-01-03',
      entryPrice: 100,
    })

    vi.mocked(repoContextMod.resolveTradeRepositoryForContext).mockResolvedValue({
      repo,
      isDemoOrGuest: false,
    })

    historicalMock.mockResolvedValue([
      { date: new Date('2023-01-01'), high: 110, low: 95 },
    ])

    const res = await handler({ context: {} } as H3Event)
    expect(res).toEqual({ success: true, processed: 1, totalFound: 1 })
    expect(historicalMock).toHaveBeenCalledWith('AAPL', expect.objectContaining({ interval: '1d' }))

    const updated = await repo.list()
    expect(updated[0].mae).toBe(5)
    expect(updated[0].mfe).toBe(10)
  })

  it('calculates MAE/MFE for SHORT trades and skips failing symbols cleanly via injected MarketDataAdapter', async () => {
    const adapter = new InMemoryTradeAdapter()
    const repo = createTradeRepository(adapter)
    await repo.create({
      status: 'Closed',
      direction: 'Short',
      pair: 'FAIL',
      date: '2023-01-01',
      exitDate: '2023-01-02',
      entryPrice: 100,
    })
    await repo.create({
      status: 'Closed',
      direction: 'Short',
      pair: 'TSLA',
      date: '2023-01-01',
      exitDate: '2023-01-03',
      entryPrice: 200,
    })

    const marketDataAdapter: MarketDataAdapter = {
      getHistoricalHighLow: vi.fn()
        .mockRejectedValueOnce(new Error('Market Data Error'))
        .mockResolvedValueOnce({ high: 210, low: 180 }),
    }

    const res = await runBackfillForRepository(repo, marketDataAdapter)
    expect(res).toEqual({ success: true, processed: 1, totalFound: 2 })

    const updated = await repo.list()
    expect(updated[0].mae).toBeUndefined()
    expect(updated[1].mae).toBe(10)
    expect(updated[1].mfe).toBe(20)
  })

  it('normalizes canonical pairs, supports createdAt fallback, preserves existing mae, and skips unknown direction', async () => {
    const adapter = new InMemoryTradeAdapter()
    const repo = createTradeRepository(adapter)

    // 1. Crypto pair without explicit date (falls back to createdAt)
    await repo.create({
      status: 'closed',
      direction: 'Long',
      pair: 'BTC/USDT',
      createdAt: '2023-01-01T10:00:00.000Z',
      exitDate: '2023-01-03T10:00:00.000Z',
      entryPrice: 100,
    })

    // 2. Forex pair with existing mae (should keep mae: 2.5 and only compute mfe)
    await repo.create({
      status: 'Closed',
      direction: 'Sell',
      pair: 'EUR/USD',
      date: '2023-01-01',
      exitDate: '2023-01-02',
      entryPrice: 1.1,
      mae: 2.5,
    })

    // 3. Unknown direction should not write bogus 0 mae/mfe
    await repo.create({
      status: 'Closed',
      direction: 'Neutral',
      pair: 'AAPL',
      date: '2023-01-01',
      exitDate: '2023-01-02',
      entryPrice: 150,
    })

    const getHistoricalHighLow = vi.fn().mockImplementation(async (symbol: string) => {
      if (symbol === 'BTC-USD') return { high: 120, low: 92 }
      if (symbol === 'EURUSD=X') return { high: 1.12, low: 1.05 }
      return { high: 160, low: 140 }
    })

    const res = await runBackfillForRepository(repo, { getHistoricalHighLow })
    expect(res).toEqual({ success: true, processed: 2, totalFound: 2 })
    expect(getHistoricalHighLow).toHaveBeenNthCalledWith(1, 'BTC-USD', '2023-01-01', '2023-01-03T10:00:00.000Z')
    expect(getHistoricalHighLow).toHaveBeenNthCalledWith(2, 'EURUSD=X', '2023-01-01', '2023-01-02')

    const updated = await repo.list()
    expect(updated[0].mae).toBe(8)
    expect(updated[0].mfe).toBe(20)
    expect(updated[1].mae).toBe(2.5)
    expect(updated[1].mfe).toBe(0.05)
    expect(updated[2].mae).toBeUndefined()
    expect(updated[2].mfe).toBeUndefined()

    // Explicit createdAt fallback when an unnormalized persisted row has empty date
    const rowWithoutDate = {
      ...updated[0],
      id: 'missing-date',
      date: undefined,
      mae: undefined,
      mfe: undefined,
    }
    const stubRepo: Parameters<typeof runBackfillForRepository>[0] = {
      ...repo,
      list: vi.fn().mockResolvedValue([rowWithoutDate]),
      updateMany: vi.fn().mockResolvedValue([]),
    }
    getHistoricalHighLow.mockClear()

    await runBackfillForRepository(stubRepo, { getHistoricalHighLow })
    expect(getHistoricalHighLow).toHaveBeenCalledWith(
      'BTC-USD',
      '2023-01-01T10:00:00.000Z',
      '2023-01-03T10:00:00.000Z'
    )
  })
})
