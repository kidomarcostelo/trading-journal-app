import { describe, it, expect, vi, beforeEach } from 'vitest'
import handler from '~/server/api/trades/backfill.post'
import { createTradeRepository } from '~/server/repositories/tradeRepository'
import { InMemoryTradeAdapter } from '~/server/repositories/inMemoryTradeAdapter'
import * as sessionContextMod from '~/server/session/sessionContext'
import * as repoContextMod from '~/server/repositories/tradeRepositoryContext'
import { H3Event } from 'h3'

vi.mock('~/server/utils/marketData', () => ({
  getHistoricalHighLow: vi.fn(),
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

    const { getHistoricalHighLow } = await import('~/server/utils/marketData')
    ;(getHistoricalHighLow as any).mockResolvedValue({ high: 110, low: 95 })

    const res = await handler({ context: {} } as H3Event)
    expect(res).toEqual({ success: true, processed: 1, totalFound: 1 })

    const updated = await repo.list()
    expect(updated[0].mae).toBe(5)
    expect(updated[0].mfe).toBe(10)
  })

  it('calculates MAE/MFE for SHORT trades and skips failing symbols cleanly', async () => {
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

    vi.mocked(repoContextMod.resolveTradeRepositoryForContext).mockResolvedValue({
      repo,
      isDemoOrGuest: false,
    })

    const { getHistoricalHighLow } = await import('~/server/utils/marketData')
    ;(getHistoricalHighLow as any)
      .mockRejectedValueOnce(new Error('Market Data Error'))
      .mockResolvedValueOnce({ high: 210, low: 180 })

    const res = await handler({ context: {} } as H3Event)
    expect(res).toEqual({ success: true, processed: 1, totalFound: 2 })

    const updated = await repo.list()
    expect(updated[0].mae).toBeUndefined()
    expect(updated[1].mae).toBe(10)
    expect(updated[1].mfe).toBe(20)
  })
})
