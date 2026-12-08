import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import TradeStats from '../../components/TradeStats.vue'
import type { Trade } from '~/types'

function makeTrade(overrides: Partial<Trade> = {}): Trade {
  return {
    id: '1',
    createdAt: '2024-02-01T10:00:00.000Z',
    pair: 'BTC/USD',
    direction: 'Long',
    status: 'Closed',
    date: '2024-02-01',
    beforePictures: [],
    afterPictures: [],
    checklistRulesChecked: [],
    mentalGame: [],
    tacticalSkill: [],
    tags: {},
    customFields: {},
    ...overrides,
  }
}

describe('TradeStats', () => {
  it('calculates closed trade metrics via the Analytics Module and excludes open trade PnL', () => {
    const trades: Trade[] = [
      makeTrade({ id: '1', status: 'Closed', pnl: 150.5 }),
      makeTrade({ id: '2', status: 'closed', pnl: -50.25 }),
      makeTrade({ id: '3', status: 'Open', pnl: 999.99 }),
    ]

    const wrapper = mount(TradeStats, {
      props: { trades },
    })

    const text = wrapper.text()
    expect(text).toContain('Trades')
    expect(text).toContain('2')
    expect(text).toContain('Total PnL')
    expect(text).toContain('100.25')
    expect(text).not.toContain('1100.24')
    expect(text).not.toContain('999.99')
    expect(text).toContain('Win Rate')
    expect(text).toContain('50.0%')
  })

  it('renders zero state cleanly when empty or only open trades exist', () => {
    const wrapper = mount(TradeStats, {
      props: {
        trades: [makeTrade({ id: 'open-1', status: 'Open', pnl: 250 })],
      },
    })

    const text = wrapper.text()
    expect(text).toContain('0')
    expect(text).toContain('0.0%')
    expect(text).not.toContain('250')
  })
})
