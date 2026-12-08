import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import handler from '../../../../server/api/trades/index.post'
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

describe('POST /api/trades', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-03-10T12:00:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('creates a canonical Trade through TradeRepository and registers new Pairs if hook provided', async () => {
    const adapter = new InMemoryTradeAdapter()
    const repo = createTradeRepository(adapter)
    const registerNewPair = vi.fn().mockResolvedValue(undefined)

    vi.mocked(repoContext.resolveTradeRepository).mockResolvedValue({
      repo,
      isDemoOrGuest: false,
      registerNewPair,
    })

    vi.mocked(readBody).mockResolvedValue({
      pair: 'BTC/USD',
      direction: 'Long',
      status: 'Open',
      tags: { Strategies: ['Breakout'] },
      isChecklistValid: true,
    })

    const created = await handler({} as any)

    expect(created).toMatchObject({
      id: '1',
      createdAt: '2026-03-10T12:00:00.000Z',
      date: '2026-03-10',
      pair: 'BTC/USD',
      direction: 'Long',
      status: 'Open',
      tags: { Strategies: ['Breakout'] },
    })
    expect((created as any).isChecklistValid).toBeUndefined()
    expect(registerNewPair).toHaveBeenCalledWith('BTC/USD')
    expect(await repo.list()).toHaveLength(1)
  })

  it('throws 400 if body is not a plain object', async () => {
    vi.mocked(readBody).mockResolvedValue(['invalid'])

    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 400,
    })
  })
})
