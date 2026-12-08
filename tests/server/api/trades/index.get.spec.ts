import { describe, it, expect, vi, beforeEach } from 'vitest'
import handler from '../../../../server/api/trades/index.get'
import { createTradeRepository } from '../../../../server/repositories/tradeRepository'
import { InMemoryTradeAdapter } from '../../../../server/repositories/inMemoryTradeAdapter'
import * as repoContext from '../../../../server/repositories/tradeRepositoryContext'

vi.mock('h3', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    defineEventHandler: (fn: any) => fn,
  }
})

vi.mock('../../../../server/repositories/tradeRepositoryContext', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    resolveTradeRepository: vi.fn(),
  }
})

describe('GET /api/trades', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns canonical Trade records from the TradeRepository', async () => {
    const adapter = new InMemoryTradeAdapter()
    const repo = createTradeRepository(adapter)
    const created = await repo.create({
      pair: 'BTC/USD',
      direction: 'Long',
      status: 'Closed',
      date: '01/15/2026',
      pnl: 320,
      beforePictures: ['https://img1.com/setup.png'],
      tags: { Strategies: ['Breakout, High Volume'] },
    })

    vi.mocked(repoContext.resolveTradeRepository).mockResolvedValue({
      repo,
      isDemoOrGuest: false,
    })

    const response = await handler({} as any)

    expect(response).toEqual([created])
    expect(response[0].pair).toBe('BTC/USD')
    expect(response[0].direction).toBe('Long')
    expect(response[0].date).toBe('2026-01-15')
    expect(response[0].beforePictures).toEqual(['https://img1.com/setup.png'])
    expect(response[0].tags).toEqual({ Strategies: ['Breakout, High Volume'] })
  })
})
