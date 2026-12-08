import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import TradeList from '../../components/TradeList.vue'
import TradeSummaryCard from '../../components/TradeSummaryCard.vue'

describe('TradeList Filtering and Sorting', () => {
  const mockTrades = [
    { id: '1', pair: 'BTC/USD', direction: 'Long', market: 'Crypto', status: 'Open', date: '2026-01-20' },
    { id: '2', pair: 'ETH/USD', direction: 'Short', market: 'Crypto', status: 'Closed', date: '2026-01-05' },
    { id: '3', pair: 'AAPL', direction: 'Long', market: 'Stocks', status: 'Cancelled', date: '2025-12-25' },
  ]

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-20T12:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('filters trades by time period (Week)', () => {
    const wrapper = mount(TradeList, {
      props: {
        trades: mockTrades,
        filterPeriod: 'week',
      },
    })

    expect(wrapper.text()).toContain('BTC/USD')
    expect(wrapper.text()).not.toContain('ETH/USD')
    expect(wrapper.text()).not.toContain('AAPL')
  })

  it('filters trades by time period (Month)', () => {
    const wrapper = mount(TradeList, {
      props: {
        trades: mockTrades,
        filterPeriod: 'month',
      },
    })

    expect(wrapper.text()).toContain('BTC/USD')
    expect(wrapper.text()).toContain('ETH/USD')
    expect(wrapper.text()).not.toContain('AAPL')
  })

  it('sorts trades by Status', () => {
    const wrapper = mount(TradeList, {
      props: {
        trades: mockTrades,
        filterPeriod: 'all',
        sortBy: 'Status',
        sortDir: 'asc',
      },
    })

    const cards = wrapper.findAllComponents(TradeSummaryCard)
    expect(cards.length).toBe(3)

    expect(cards[0].props('trade').id).toBe('1')
    expect(cards[1].props('trade').id).toBe('2')
    expect(cards[2].props('trade').id).toBe('3')
  })

  it('filters trades by selectedChips in AND and OR modes', () => {
    const taggedTrades = [
      { ...mockTrades[0], tags: { Strategies: ['Breakout'], Timeframe: ['1h'] } },
      { ...mockTrades[1], tags: { Strategies: ['Pullback'], Timeframe: ['1h'] } },
      { ...mockTrades[2], tags: { Strategies: ['Breakout'], Timeframe: ['4h'] } },
    ]

    const andWrapper = mount(TradeList, {
      props: {
        trades: taggedTrades,
        filterPeriod: 'all',
        selectedChips: { Strategies: ['Breakout'], Timeframe: ['1h'] },
        chipMatchMode: 'AND',
      },
    })
    expect(andWrapper.text()).toContain('BTC/USD')
    expect(andWrapper.text()).not.toContain('ETH/USD')
    expect(andWrapper.text()).not.toContain('AAPL')

    const orWrapper = mount(TradeList, {
      props: {
        trades: taggedTrades,
        filterPeriod: 'all',
        selectedChips: { Strategies: ['Breakout'], Timeframe: ['1h'] },
        chipMatchMode: 'OR',
      },
    })
    expect(orWrapper.text()).toContain('BTC/USD')
    expect(orWrapper.text()).toContain('ETH/USD')
    expect(orWrapper.text()).toContain('AAPL')
  })
})
