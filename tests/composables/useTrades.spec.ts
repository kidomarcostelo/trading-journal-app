import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { ref } from 'vue'
import { useTrades } from '../../composables/useTrades'
import type { Trade } from '../../types'

describe('useTrades Composable', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-11T12:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const baseTrade = {
    createdAt: '2026-01-01T00:00:00.000Z',
    beforePictures: [] as string[],
    afterPictures: [] as string[],
    checklistRulesChecked: [] as string[],
    mentalGame: [] as string[],
    tacticalSkill: [] as string[],
    tags: {},
    customFields: {},
  }

  const mockTrades = ref<Trade[]>([
    { ...baseTrade, id: '1', pair: 'BTC/USD', direction: 'Long', market: 'Crypto', status: 'Open', date: '2026-01-11' },
    { ...baseTrade, id: '2', pair: 'ETH/USD', direction: 'Short', market: 'Crypto', status: 'Closed', date: '2026-01-10' },
    { ...baseTrade, id: '3', pair: 'AAPL', direction: 'Long', market: 'Stocks', status: 'Cancelled', date: '2025-12-25' },
    { ...baseTrade, id: '4', pair: 'SOL/USD', direction: 'Long', market: 'Crypto', status: 'Missed', date: '2026-01-12' },
    { ...baseTrade, id: '5', pair: 'EUR/USD', direction: 'Short', market: 'Forex', status: 'Open', date: '2026-01-01' },
    { ...baseTrade, id: '6', pair: 'XRP/USD', direction: 'Long', market: 'Crypto', status: 'Open', date: '2026-01-11' },
    { ...baseTrade, id: '7', pair: 'TSLA', direction: 'Short', market: 'Stocks', status: 'Closed', date: '2025-12-01' },
  ])

  it('initializes with default values', () => {
    const { filterPeriod, sortBy, filteredTrades } = useTrades(mockTrades)
    expect(filterPeriod.value).toBe('all')
    expect(sortBy.value).toBe('Date')
    expect(filteredTrades.value.length).toBe(7)
  })

  it('filters by Week (Current Week starts Sunday Jan 11)', () => {
    const { filterPeriod, filteredTrades } = useTrades(mockTrades)
    filterPeriod.value = 'week'

    const ids = filteredTrades.value.map(t => t.id)
    expect(ids).toContain('1')
    expect(ids).toContain('4')
    expect(ids).toContain('6')
    expect(ids).not.toContain('2')
    expect(ids).not.toContain('5')
  })

  it('filters by Last Week (Jan 4 - Jan 10)', () => {
    const { filterPeriod, filteredTrades } = useTrades(mockTrades)
    filterPeriod.value = 'last-week'

    const ids = filteredTrades.value.map(t => t.id)
    expect(ids).toContain('2')
    expect(ids).not.toContain('1')
    expect(ids).not.toContain('5')
  })

  it('filters by Month (Jan 2026)', () => {
    const { filterPeriod, filteredTrades } = useTrades(mockTrades)
    filterPeriod.value = 'month'

    const ids = filteredTrades.value.map(t => t.id)
    expect(ids).toContain('1')
    expect(ids).toContain('2')
    expect(ids).toContain('4')
    expect(ids).toContain('5')
    expect(ids).toContain('6')
    expect(ids).not.toContain('3')
    expect(ids).not.toContain('7')
  })

  it('filters by Last Month (Dec 2025)', () => {
    const { filterPeriod, filteredTrades } = useTrades(mockTrades)
    filterPeriod.value = 'last-month'

    const ids = filteredTrades.value.map(t => t.id)
    expect(ids).toContain('3')
    expect(ids).toContain('7')
    expect(ids).not.toContain('1')
  })

  it('filters by Custom Range', () => {
    const { filterPeriod, startDate, endDate, filteredTrades } = useTrades(mockTrades)

    filterPeriod.value = 'custom'
    startDate.value = '2026-01-05'
    endDate.value = '2026-01-10'

    const ids = filteredTrades.value.map(t => t.id)
    expect(ids).toContain('2')
    expect(ids).not.toContain('1')
    expect(ids).not.toContain('5')

    startDate.value = '2026-01-11'
    endDate.value = ''
    const idsStart = filteredTrades.value.map(t => t.id)
    expect(idsStart).toContain('1')
    expect(idsStart).toContain('6')
    expect(idsStart).toContain('4')
    expect(idsStart).not.toContain('2')
  })

  it('sorts by Status', () => {
    const { filterPeriod, sortBy, sortDir, filteredTrades } = useTrades(mockTrades)
    filterPeriod.value = 'all'
    sortBy.value = 'Status'

    sortDir.value = 'asc'
    let statuses = filteredTrades.value.map(t => t.status)
    expect(statuses[0]).toBe('Open')
    expect(statuses[3]).toBe('Closed')

    sortDir.value = 'desc'
    statuses = filteredTrades.value.map(t => t.status)
    expect(statuses[0]).toBe('Missed')
  })

  it('sorts by Date', () => {
    const { filterPeriod, sortBy, sortDir, filteredTrades } = useTrades(mockTrades)
    filterPeriod.value = 'all'
    sortBy.value = 'Date'

    sortDir.value = 'desc'
    let ids = filteredTrades.value.map(t => t.id)
    expect(ids[0]).toBe('4')

    sortDir.value = 'asc'
    ids = filteredTrades.value.map(t => t.id)
    expect(['3', '7']).toContain(ids[0])
    expect(['3', '7']).toContain(ids[1])
    expect(ids[2]).toBe('5')
  })

  it('filters trades by selected chips with AND and OR matching modes', () => {
    const taggedTrades = ref<Trade[]>([
      {
        ...baseTrade,
        id: 't1',
        pair: 'BTC/USD',
        status: 'Closed',
        date: '2026-01-11',
        pnl: 300,
        tags: { Strategies: ['Breakout', 'Pullback'], Timeframe: ['1h'] },
      },
      {
        ...baseTrade,
        id: 't2',
        pair: 'ETH/USD',
        status: 'Closed',
        date: '2026-01-10',
        pnl: -100,
        tags: { Strategies: ['Pullback'], Timeframe: ['1h'] },
      },
      {
        ...baseTrade,
        id: 't3',
        pair: 'SOL/USD',
        status: 'Closed',
        date: '2026-01-09',
        pnl: 200,
        tags: { Strategies: ['Breakout'], Timeframe: ['4h'] },
      },
      {
        ...baseTrade,
        id: 't4',
        pair: 'AAPL',
        status: 'Closed',
        date: '2025-12-20',
        pnl: 500,
        tags: { Strategies: ['Breakout'], Timeframe: ['1h'] },
      },
    ])

    const {
      filterPeriod,
      selectedChips,
      chipMatchMode,
      activeChipCount,
      toggleChipFilter,
      clearChipFilters,
      filteredTrades,
    } = useTrades(taggedTrades)

    expect(chipMatchMode.value).toBe('AND')
    expect(activeChipCount.value).toBe(0)
    expect(filteredTrades.value.map(t => t.id)).toEqual(['t1', 't2', 't3', 't4'])

    // Select Strategies: Breakout and Timeframe: 1h
    toggleChipFilter('Strategies', 'Breakout')
    toggleChipFilter('Timeframe', '1h')
    expect(activeChipCount.value).toBe(2)

    // AND mode: requires BOTH Breakout and 1h
    expect(filteredTrades.value.map(t => t.id)).toEqual(['t1', 't4'])

    // OR mode: matches ANY selected chip (Breakout OR 1h)
    chipMatchMode.value = 'OR'
    expect(filteredTrades.value.map(t => t.id)).toEqual(['t1', 't2', 't3', 't4'])

    // Combine chip filter with timeframe filter (Jan month excludes t4 from Dec 2025)
    filterPeriod.value = 'month'
    expect(filteredTrades.value.map(t => t.id)).toEqual(['t1', 't2', 't3'])

    // Multiple chips within same category: AND requires both tags, OR accepts either
    filterPeriod.value = 'all'
    clearChipFilters()
    expect(activeChipCount.value).toBe(0)
    expect(selectedChips.value).toEqual({})

    toggleChipFilter('Strategies', 'Breakout')
    toggleChipFilter('Strategies', 'Pullback')
    chipMatchMode.value = 'AND'
    expect(filteredTrades.value.map(t => t.id)).toEqual(['t1'])

    chipMatchMode.value = 'OR'
    expect(filteredTrades.value.map(t => t.id)).toEqual(['t1', 't2', 't3', 't4'])

    // Toggling off removes empty category keys cleanly
    toggleChipFilter('Strategies', 'Breakout')
    toggleChipFilter('Strategies', 'Pullback')
    expect(activeChipCount.value).toBe(0)
    expect(selectedChips.value).toEqual({})
  })
})
