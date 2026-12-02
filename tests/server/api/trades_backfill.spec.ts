import { describe, it, expect, vi, beforeEach } from 'vitest'
import handler from '~/server/api/trades/backfill.post'
import { H3Event } from 'h3'

vi.mock('~/server/utils/marketData', () => ({
  getHistoricalHighLow: vi.fn(),
}))

global.$fetch = vi.fn() as any

describe('Trades Backfill API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should calculate MAE/MFE correctly for LONG canonical trades', async () => {
    const mockTrades = [
      {
        id: '1',
        createdAt: '2023-01-01T00:00:00.000Z',
        status: 'Closed',
        direction: 'Long',
        pair: 'AAPL',
        date: '2023-01-01',
        exitDate: '2023-01-03',
        entryPrice: 100,
        beforePictures: [],
        afterPictures: [],
        checklistRulesChecked: [],
        mentalGame: [],
        tacticalSkill: [],
        tags: {},
        customFields: {},
      },
    ]
    ;(global.$fetch as any).mockResolvedValue(mockTrades)

    const { getHistoricalHighLow } = await import('~/server/utils/marketData')
    ;(getHistoricalHighLow as any).mockResolvedValue({ high: 110, low: 95 })

    const event = { context: {} } as H3Event
    await handler(event)

    expect(global.$fetch).toHaveBeenCalledWith('/api/trades/batch', expect.objectContaining({
      method: 'PUT',
      body: [{
        id: '1',
        mae: 5,
        mfe: 10,
      }],
    }))
  })

  it('should calculate MAE/MFE correctly for SHORT canonical trades', async () => {
    const mockTrades = [
      {
        id: '2',
        createdAt: '2023-01-01T00:00:00.000Z',
        status: 'Closed',
        direction: 'Short',
        pair: 'TSLA',
        date: '2023-01-01',
        exitDate: '2023-01-03',
        entryPrice: 200,
        beforePictures: [],
        afterPictures: [],
        checklistRulesChecked: [],
        mentalGame: [],
        tacticalSkill: [],
        tags: {},
        customFields: {},
      },
    ]
    ;(global.$fetch as any).mockResolvedValue(mockTrades)

    const { getHistoricalHighLow } = await import('~/server/utils/marketData')
    ;(getHistoricalHighLow as any).mockResolvedValue({ high: 210, low: 180 })

    const event = { context: {} } as H3Event
    await handler(event)

    expect(global.$fetch).toHaveBeenCalledWith('/api/trades/batch', expect.objectContaining({
      method: 'PUT',
      body: [{
        id: '2',
        mae: 10,
        mfe: 20,
      }],
    }))
  })

  it('should continue processing even if one trade fails', async () => {
    const mockTrades = [
      { id: '1', status: 'Closed', direction: 'Long', pair: 'FAIL', date: '2023-01-01', exitDate: '2023-01-02', entryPrice: 100 },
      { id: '2', status: 'Closed', direction: 'Long', pair: 'PASS', date: '2023-01-01', exitDate: '2023-01-02', entryPrice: 100 },
    ]
    ;(global.$fetch as any).mockResolvedValue(mockTrades)

    const { getHistoricalHighLow } = await import('~/server/utils/marketData')
    ;(getHistoricalHighLow as any)
      .mockRejectedValueOnce(new Error('Market Data Error'))
      .mockResolvedValueOnce({ high: 110, low: 90 })

    const event = { context: {} } as H3Event
    const result = await handler(event)

    expect(result.processed).toBe(1)
    expect(global.$fetch).toHaveBeenCalledWith('/api/trades/batch', expect.objectContaining({
      body: [{ id: '2', mae: 10, mfe: 10 }],
    }))
  })
})
