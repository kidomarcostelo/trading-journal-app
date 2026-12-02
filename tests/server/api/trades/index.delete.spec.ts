import { describe, it, expect, vi, beforeEach } from 'vitest'
import handler from '../../../../server/api/trades/index.delete'
import { createTradeRepository } from '../../../../server/repositories/tradeRepository'
import { InMemoryTradeAdapter } from '../../../../server/repositories/inMemoryTradeAdapter'
import * as repoContext from '../../../../server/repositories/tradeRepositoryContext'
import { getQuery } from 'h3'

vi.mock('h3', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    defineEventHandler: (fn: any) => fn,
    getQuery: vi.fn(),
  }
})

vi.mock('../../../../server/repositories/tradeRepositoryContext', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    resolveTradeRepository: vi.fn(),
  }
})

describe('DELETE /api/trades', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('deletes an existing trade by persistent ID', async () => {
    const adapter = new InMemoryTradeAdapter()
    const repo = createTradeRepository(adapter)
    await repo.create({ pair: 'BTC/USD' })
    await repo.create({ pair: 'ETH/USD' })

    vi.mocked(repoContext.resolveTradeRepository).mockResolvedValue({
      repo,
      isDemoOrGuest: false,
    })
    vi.mocked(getQuery).mockReturnValue({ id: '1' })

    const res = await handler({} as any)

    expect(res).toEqual({ success: true })
    const remaining = await repo.list()
    expect(remaining.map(t => t.id)).toEqual(['2'])
  })

  it('throws 400 if ID query parameter is missing', async () => {
    vi.mocked(getQuery).mockReturnValue({})

    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 400,
      statusMessage: 'Trade ID is required for deletion.',
    })
  })

  it('throws 404 if trade does not exist', async () => {
    const repo = createTradeRepository(new InMemoryTradeAdapter())
    vi.mocked(repoContext.resolveTradeRepository).mockResolvedValue({
      repo,
      isDemoOrGuest: false,
    })
    vi.mocked(getQuery).mockReturnValue({ id: '999' })

    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 404,
    })
  })
})
