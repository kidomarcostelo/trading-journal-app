import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import AnalyticsDashboard from '../../components/AnalyticsDashboard.vue'
import type { Trade } from '~/types'

vi.mock('lucide-vue-next', () => ({
  TrendingUp: { render: () => h('div') },
  TrendingDown: { render: () => h('div') },
  Percent: { render: () => h('div') },
  Activity: { render: () => h('div') },
  Clock: { render: () => h('div') },
  Award: { render: () => h('div') },
  Brain: { render: () => h('div') },
  Compass: { render: () => h('div') },
  RefreshCw: { render: () => h('div') },
  Database: { render: () => h('div') },
  AlertCircle: { render: () => h('div') },
  RefreshCcw: { render: () => h('div') },
  ShieldCheck: { render: () => h('div') },
}))

const fetchSpy = vi.fn()
vi.stubGlobal('$fetch', fetchSpy)

const EquityCurveChartStub = defineComponent({
  name: 'EquityCurveChart',
  props: ['data'],
  template: '<div data-testid="equity-curve-chart" />',
})

const PerformanceHeatmapStub = defineComponent({
  name: 'PerformanceHeatmap',
  props: ['trades'],
  template: '<div data-testid="performance-heatmap" />',
})

const RiskDashboardStub = defineComponent({
  name: 'RiskDashboard',
  props: ['trades'],
  template: '<div data-testid="risk-dashboard" />',
})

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

describe('AnalyticsDashboard', () => {
  beforeEach(() => {
    fetchSpy.mockReset()
  })

  it('computes real summary metrics and equity curve in-process without calling /api/analytics/risk', () => {
    const trades: Trade[] = [
      makeTrade({
        id: '1',
        status: 'Closed',
        pnl: 200,
        risk: 100,
        rulesFollowed: true,
        mentalCategory: 'A-Game',
        createdAt: '2024-02-01T10:00:00.000Z',
        exitDate: '2024-02-01T12:00:00.000Z',
        date: '2024-02-01',
      }),
      makeTrade({
        id: '2',
        status: 'closed',
        pnl: -100,
        risk: 100,
        rulesFollowed: false,
        mentalCategory: 'B-Game',
        createdAt: '2024-02-02T10:00:00.000Z',
        exitDate: '2024-02-02T11:00:00.000Z',
        date: '2024-02-02',
      }),
      makeTrade({
        id: '3',
        status: 'Open',
        pnl: 5000,
        risk: 100,
        rulesFollowed: true,
        date: '2024-02-03',
      }),
    ]

    const wrapper = mount(AnalyticsDashboard, {
      props: { trades },
      global: {
        stubs: {
          EquityCurveChart: EquityCurveChartStub,
          PerformanceHeatmap: PerformanceHeatmapStub,
          RiskDashboard: RiskDashboardStub,
        },
      },
    })

    expect(fetchSpy).not.toHaveBeenCalled()

    const text = wrapper.text()
    expect(text).toContain('Net PnL')
    expect(text).toContain('+100')
    expect(text).toContain('Win Rate')
    expect(text).toContain('50%')
    expect(text).toContain('Profit Factor')
    expect(text).toContain('Expectancy')
    expect(text).toContain('Closed Trades')
    expect(text).toContain('0.5R')
    expect(text).toContain('50%')
    expect(text).toContain('0d 2h')
    expect(text).toContain('0d 1h')
    expect(text).toContain('A-Game')
    expect(text).toContain('B-Game')
    expect(text).toContain('Run Backfill')

    const equityChart = wrapper.findComponent(EquityCurveChartStub)
    expect(equityChart.props('data')).toEqual([
      { date: 'Initial', equity: 10000 },
      { date: '2024-02-01T12:00:00.000Z', equity: 10200 },
      { date: '2024-02-02T11:00:00.000Z', equity: 10100 },
    ])
  })
})
