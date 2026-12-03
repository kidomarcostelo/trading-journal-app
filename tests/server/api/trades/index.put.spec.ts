import { describe, it, expect, vi, beforeEach } from 'vitest'
import handler from '../../../../server/api/trades/index.put'
import { createTradeRepository } from '../../../../server/repositories/tradeRepository'
import { InMemoryTradeAdapter } from '../../../../server/repositories/inMemoryTradeAdapter'
import * as repoContext from '../../../../server/repositories/tradeRepositoryContext'
import { readBody } from 'h3'

vi.mock('h3', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    defineEventHandler: (fn: any) => fn,
    readBody: vi.fn(),
  }
})

vi.mock('../../../../server/repositories/tradeRepositoryContext', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    resolveTradeRepository: vi.fn(),
  }
})

describe('PUT /api/trades', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('merges a partial update onto a Trade by ID and returns canonical Trade', async () => {
    const adapter = new InMemoryTradeAdapter()
    const repo = createTradeRepository(adapter)
    await repo.create({ pair: 'ETH/USD', direction: 'Short', entryPrice: 3000 })

    vi.mocked(repoContext.resolveTradeRepository).mockResolvedValue({
      repo,
      isDemoOrGuest: false,
    })

    vi.mocked(readBody).mockResolvedValue({
      id: '1',
      entryPrice: 3100,
      status: 'Closed',
      isChecklistValid: true,
    })

    const result = await handler({} as any)

    expect(result.success).toBe(true)
    expect(result.trade).toMatchObject({
      id: '1',
      pair: 'ETH/USD',
      direction: 'Short',
      entryPrice: 3100,
      status: 'Closed',
    })
  })

  it('throws 400 if ID is missing', async () => {
    vi.mocked(readBody).mockResolvedValue({ pair: 'BTC/USD' })

    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 400,
      statusMessage: 'Trade ID is required for updates.',
    })
  })

  it('maps TradeNotFoundError to HTTP 404', async () => {
    const repo = createTradeRepository(new InMemoryTradeAdapter())
    vi.mocked(repoContext.resolveTradeRepository).mockResolvedValue({
      repo,
      isDemoOrGuest: false,
    })
    vi.mocked(readBody).mockResolvedValue({ id: '999', status: 'Closed' })

    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 404,
    })
  })
})
