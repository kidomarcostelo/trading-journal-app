import { describe, it, expect, vi, beforeEach } from 'vitest'
import handler from '~/server/api/analytics/risk.get'
import { createTradeRepository } from '~/server/repositories/tradeRepository'
import { InMemoryTradeAdapter } from '~/server/repositories/inMemoryTradeAdapter'
import * as sessionContextMod from '~/server/session/sessionContext'
import * as repoContextMod from '~/server/repositories/tradeRepositoryContext'
import { H3Event } from 'h3'

vi.mock('h3', async () => {
  const actual = await vi.importActual('h3')
  return {
    ...(actual as any),
    getQuery: vi.fn(),
  }
})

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

describe('Analytics Risk API (in-process via SessionContext)', () => {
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

  it('processes trades from TradeRepository in-process without $fetch and computes risk metrics', async () => {
    const { getQuery } = await import('h3')
    ;(getQuery as any).mockReturnValue({ initialBalance: 1000, riskPerTrade: 0.02 })

    const adapter = new InMemoryTradeAdapter()
    const repo = createTradeRepository(adapter)
    await repo.create({ status: 'Closed', pnl: 100, date: '2023-01-01' })
    await repo.create({ status: 'Closed', pnl: -50, date: '2023-01-02' })

    vi.mocked(repoContextMod.resolveTradeRepositoryForContext).mockResolvedValue({
      repo,
      isDemoOrGuest: false,
    })

    const result = await handler({ context: {} } as H3Event)

    expect(result).toHaveProperty('riskOfRuin')
    expect(result).toHaveProperty('equityCurve')
    expect(result.metrics.winRate).toBe(0.5)
    expect(result.equityCurve.length).toBe(3)
  })

  it('uses default riskPerTrade and initialBalance if query params are missing or empty strings', async () => {
    const { getQuery } = await import('h3')
    ;(getQuery as any).mockReturnValue({ initialBalance: '', riskPerTrade: '' })

    const repo = createTradeRepository(new InMemoryTradeAdapter())
    vi.mocked(repoContextMod.resolveTradeRepositoryForContext).mockResolvedValue({
      repo,
      isDemoOrGuest: false,
    })

    const result = await handler({ context: {} } as H3Event)
    expect(result.metrics.initialBalance).toBe(10000)
    expect(result.metrics.riskPerTrade).toBe(0.02)
    expect(result.riskOfRuin).toBe(0)
  })
})
