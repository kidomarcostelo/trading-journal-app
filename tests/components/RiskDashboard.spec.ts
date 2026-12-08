import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import RiskDashboard from '../../components/RiskDashboard.vue'
import type { Trade } from '~/types'

vi.mock('lucide-vue-next', () => ({
  AlertCircle: { render: () => h('div') },
  TrendingDown: { render: () => h('div') },
  RefreshCcw: { render: () => h('div') },
  ShieldCheck: { render: () => h('div') },
}))

const fetchSpy = vi.fn()
vi.stubGlobal('$fetch', fetchSpy)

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

describe('RiskDashboard', () => {
  beforeEach(() => {
    fetchSpy.mockReset()
  })

  it('computes risk metrics in-process over canonical trades without calling /api/analytics/risk', async () => {
    // Closed: +120, -100 on balance=1000, riskPerTrade=0.2 => riskDollars=200
    // edge = 0.5*120 - 0.5*100 = 10 => A = 0.05, units = 5 => ((0.95/1.05)^5)*100 = 60.63%
    // Peak=1120, Drop=100 => MDD = 8.93%, maxConsecutiveLosses = 1
    const trades: Trade[] = [
      makeTrade({ id: '1', status: 'Closed', pnl: 120, date: '2024-02-01' }),
      makeTrade({ id: '2', status: 'closed', pnl: -100, date: '2024-02-02' }),
      makeTrade({ id: '3', status: 'Open', pnl: -500, date: '2024-02-03' }),
    ]

    const wrapper = mount(RiskDashboard, {
      props: {
        trades,
        initialBalance: 1000,
        riskPerTrade: 0.2,
      },
    })

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('Analyzing risk profile...')
    expect(wrapper.text()).toContain('60.63%')
    expect(wrapper.text()).toContain('8.93%')
    expect(wrapper.text()).toContain('another 1?')

    // Reactive update without network calls
    await wrapper.setProps({
      trades: [
        ...trades,
        makeTrade({ id: '4', status: 'Closed', pnl: -100, date: '2024-02-04' }),
      ],
    })

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('another 2?')
  })
})
