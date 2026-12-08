import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createTradeRepository } from '~/server/repositories/tradeRepository'
import { InMemoryTradeAdapter } from '~/server/repositories/inMemoryTradeAdapter'
import { TradeNotFoundError } from '~/server/repositories/tradeSchema'

describe('TradeRepository (InMemoryTradeAdapter)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-03-10T14:30:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('creates and lists a canonical Trade while dropping transient UI and unknown keys', async () => {
    const adapter = new InMemoryTradeAdapter()
    const repo = createTradeRepository(adapter)

    const created = await repo.create({
      pair: 'BTC/USD',
      direction: 'Long',
      status: 'Open',
      tags: { Strategies: ['Breakout, High Volume'] },
      isChecklistValid: true,
      unknownTempFlag: 'ignore-me',
    } as any)

    expect(created.id).toBe('1')
    expect(created.createdAt).toBe('2026-03-10T14:30:00.000Z')
    expect(created.date).toBe('2026-03-10')
    expect(created.pair).toBe('BTC/USD')
    expect(created.direction).toBe('Long')
    expect(created.beforePictures).toEqual([])
    expect(created.afterPictures).toEqual([])
    expect(created.checklistRulesChecked).toEqual([])
    expect(created.mentalGame).toEqual([])
    expect(created.tacticalSkill).toEqual([])
    expect(created.tags).toEqual({ Strategies: ['Breakout, High Volume'] })
    expect(created.customFields).toEqual({})
    expect((created as any).isChecklistValid).toBeUndefined()
    expect((created as any).unknownTempFlag).toBeUndefined()

    const listed = await repo.list()
    expect(listed).toEqual([created])
  })

  it('merges partial updates onto stored records and preserves customFields and untouched tags', async () => {
    const adapter = new InMemoryTradeAdapter([
      {
        id: '10',
        createdAt: '2026-03-01T09:00:00.000Z',
        date: '2026-03-01',
        pair: 'NVDA',
        direction: 'Long',
        status: 'Open',
        risk: 100,
        beforePictures: ['https://example.com/before.png'],
        afterPictures: [],
        checklistRulesChecked: ['Trend aligned'],
        mentalGame: [],
        tacticalSkill: [],
        tags: { Strategies: ['Breakout'], Setups: ['Flag Break'] },
        customFields: { BrokerNote: 'Keep me' },
      },
    ])
    const repo = createTradeRepository(adapter)

    const updated = await repo.update('10', {
      status: 'Closed',
      exitDate: '03/05/2026',
      pnl: 350,
      tags: { Setups: ['Opening Range Breakout'] },
      isChecklistValid: false,
    } as any)

    expect(updated).toMatchObject({
      id: '10',
      pair: 'NVDA',
      direction: 'Long',
      status: 'Closed',
      date: '2026-03-01',
      exitDate: '2026-03-05',
      risk: 100,
      pnl: 350,
      beforePictures: ['https://example.com/before.png'],
      checklistRulesChecked: ['Trend aligned'],
      tags: {
        Strategies: ['Breakout'],
        Setups: ['Opening Range Breakout'],
      },
      customFields: { BrokerNote: 'Keep me' },
    })
    expect((updated as any).isChecklistValid).toBeUndefined()
  })

  it('batch updates multiple trades and deletes by persistent ID', async () => {
    const adapter = new InMemoryTradeAdapter()
    const repo = createTradeRepository(adapter)

    const t1 = await repo.create({ pair: 'ETH/USD', status: 'Open', risk: 50 })
    const t2 = await repo.create({ pair: 'SOL/USD', status: 'Open', risk: 75 })

    const updated = await repo.updateMany([
      { id: t1.id, status: 'Closed', pnl: 150 },
      { id: t2.id, mae: 12.5 },
    ])

    expect(updated).toHaveLength(2)
    expect(updated[0]).toMatchObject({ id: t1.id, pair: 'ETH/USD', status: 'Closed', pnl: 150, risk: 50 })
    expect(updated[1]).toMatchObject({ id: t2.id, pair: 'SOL/USD', status: 'Open', mae: 12.5, risk: 75 })

    await repo.delete(t1.id)
    const remaining = await repo.list()
    expect(remaining.map(t => t.id)).toEqual([t2.id])
  })

  it('throws a typed 404 TradeNotFoundError when updating, batch updating, or deleting a missing ID', async () => {
    const adapter = new InMemoryTradeAdapter()
    const repo = createTradeRepository(adapter)
    const existing = await repo.create({ pair: 'AAPL', status: 'Open' })

    await expect(repo.update('missing-id', { status: 'Closed' })).rejects.toThrow(TradeNotFoundError)
    await expect(repo.update('missing-id', { status: 'Closed' })).rejects.toMatchObject({ statusCode: 404 })

    await expect(
      repo.updateMany([
        { id: existing.id, status: 'Closed' },
        { id: 'row-0', status: 'Closed' },
      ])
    ).rejects.toThrow(TradeNotFoundError)

    // Ensure updateMany did not partially persist before throwing
    const afterFailedBatch = await repo.list()
    expect(afterFailedBatch[0].status).toBe('Open')

    await expect(repo.delete('999')).rejects.toThrow(TradeNotFoundError)
  })

  it('rejects duplicate explicit IDs and advances auto-incremented IDs past explicit numeric IDs', async () => {
    const adapter = new InMemoryTradeAdapter()
    const repo = createTradeRepository(adapter)

    const explicit = await repo.create({ id: '5', pair: 'BTC/USD' })
    expect(explicit.id).toBe('5')

    const next = await repo.create({ pair: 'ETH/USD' })
    expect(next.id).toBe('6')

    await expect(repo.create({ id: '5', pair: 'SOL/USD' })).rejects.toMatchObject({ statusCode: 409 })
  })
})
