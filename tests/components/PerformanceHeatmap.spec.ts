import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import PerformanceHeatmap from '../../components/PerformanceHeatmap.vue'
import type { HeatmapDaySeries } from '~/utils/analytics'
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

const ApexChartStub = defineComponent({
  name: 'apexchart',
  props: ['series', 'options', 'type', 'height'],
  template: '<div data-testid="heatmap-series" :data-series="JSON.stringify(series)" />',
})

describe('PerformanceHeatmap', () => {
  it('computes weekday PnL series via Analytics Module with local calendar parsing', () => {
    // 2024-02-01 is Thursday, 2024-02-02 is Friday, 2024-02-03 is Saturday
    const trades: Trade[] = [
      makeTrade({ id: '1', status: 'Closed', pnl: 150, date: '2024-02-01' }),
      makeTrade({ id: '2', status: 'closed', pnl: 50, date: '2024-02-01T00:00:00.000Z' }),
      makeTrade({ id: '3', status: 'Open', pnl: 999, date: '2024-02-02' }),
      makeTrade({ id: '4', status: 'Closed', pnl: -75, date: '2024-02-03' }),
    ]

    const wrapper = mount(PerformanceHeatmap, {
      props: { trades },
      global: {
        stubs: {
          'client-only': { template: '<div><slot /></div>' },
          apexchart: ApexChartStub,
        },
      },
    })

    const chart = wrapper.findComponent(ApexChartStub)
    expect(chart.exists()).toBe(true)

    const rawSeries = chart.props('series')
    const series: HeatmapDaySeries[] = Array.isArray(rawSeries) ? rawSeries : []
    const byDay = Object.fromEntries(series.map(entry => [entry.name, entry.data[0].y]))

    expect(byDay.Thu).toBe(200)
    expect(byDay.Fri).toBe(0)
    expect(byDay.Sat).toBe(-75)
  })
})
