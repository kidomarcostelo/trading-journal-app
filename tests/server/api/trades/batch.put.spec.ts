import { describe, it, expect, vi, beforeEach } from 'vitest'
import handler from '../../../../server/api/trades/batch.put'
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

describe('PUT /api/trades/batch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('updates multiple canonical trades in one batch through TradeRepository', async () => {
    const adapter = new InMemoryTradeAdapter()
    const repo = createTradeRepository(adapter)
    await repo.create({ pair: 'BTC/USD', status: 'Open', risk: 100 })
    await repo.create({ pair: 'ETH/USD', status: 'Open', risk: 50 })

    vi.mocked(repoContext.resolveTradeRepository).mockResolvedValue({
      repo,
      isDemoOrGuest: false,
    })

    vi.mocked(readBody).mockResolvedValue([
      { id: '1', status: 'Closed', pnl: 250 },
      { id: '2', status: 'Closed', pnl: -50 },
    ])

    const result = await handler({} as any)

    expect(result).toMatchObject({
      success: true,
      count: 2,
    })
    expect(result.trades).toHaveLength(2)
    expect(result.trades?.[0]).toMatchObject({ id: '1', pair: 'BTC/USD', status: 'Closed', pnl: 250, risk: 100 })
    expect(result.trades?.[1]).toMatchObject({ id: '2', pair: 'ETH/USD', status: 'Closed', pnl: -50, risk: 50 })
  })

  it('throws 400 if body is not an array', async () => {
    vi.mocked(readBody).mockResolvedValue({ id: '1' })

    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 400,
      statusMessage: 'Request body must be an array of trades.',
    })
  })

  it('throws 400 if any item in the batch is missing a valid non-empty ID', async () => {
    vi.mocked(readBody).mockResolvedValue([
      { id: '1', status: 'Closed' },
      { id: '   ', status: 'Closed' },
    ])

    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 400,
    })
  })

  it('maps missing trade IDs to HTTP 404', async () => {
    const repo = createTradeRepository(new InMemoryTradeAdapter())
    vi.mocked(repoContext.resolveTradeRepository).mockResolvedValue({
      repo,
      isDemoOrGuest: false,
    })
    vi.mocked(readBody).mockResolvedValue([{ id: 'missing-id', status: 'Closed' }])

    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 404,
    })
  })
})
