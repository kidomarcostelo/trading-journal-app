import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { h, Suspense, defineComponent } from 'vue'
import TradeDataTable from '../../components/TradeDataTable.vue'

vi.stubGlobal('useFetch', vi.fn().mockResolvedValue({
  data: {
    value: [
      { id: 'Status', values: ['Open', 'Closed', 'Cancelled', 'Missed'] },
      { id: 'Direction', values: ['Long', 'Short'] },
      { id: 'Market', values: ['Crypto', 'Forex', 'Indices', 'Stocks', 'Commodities'] },
    ],
  },
  pending: { value: false },
}))

const mountSuspense = (component: any, props: any = {}) => {
  return mount(defineComponent({
    render() {
      return h(Suspense, null, {
        default: h(component, props),
        fallback: h('div', 'Loading...'),
      })
    },
  }))
}

describe('TradeDataTable', () => {
  const mockTrade = {
    id: '1',
    direction: 'Long',
    market: 'Crypto',
    status: 'Open',
    risk: 100,
    pnl: 250,
  }

  it('renders labels and data from canonical trade props', async () => {
    const wrapper = mountSuspense(TradeDataTable, { trade: mockTrade })
    await new Promise(resolve => setTimeout(resolve, 50))

    expect(wrapper.text()).toContain('Direction')
    expect(wrapper.text()).toContain('Market')
    expect(wrapper.text()).toContain('Status')
    expect(wrapper.text()).toContain('Risk')
    expect(wrapper.text()).toContain('PNL')
    expect(wrapper.text()).toContain('RR')

    const selects = wrapper.findAll('select')
    expect(selects[0].element.value).toBe('Crypto')
    expect(selects[1].element.value).toBe('Open')

    const inputs = wrapper.findAll('input')
    expect(inputs[0].element.value).toBe('100')
    expect(inputs[1].element.value).toBe('250')
  })

  it('emits canonical partial update when an input changes', async () => {
    const wrapper = mountSuspense(TradeDataTable, { trade: mockTrade })
    await new Promise(resolve => setTimeout(resolve, 50))

    const inputs = wrapper.findAll('input')
    await inputs[0].setValue('150')

    const childComponent = wrapper.findComponent(TradeDataTable)
    expect(childComponent.emitted('update')).toBeTruthy()
    const emittedValue = childComponent.emitted('update')![0][0] as any
    expect(emittedValue.risk).toBe(150)
  })

  it('emits null rather than undefined when clearing numeric inputs so JSON serialization preserves the clear', async () => {
    const wrapper = mountSuspense(TradeDataTable, { trade: mockTrade })
    await new Promise(resolve => setTimeout(resolve, 50))

    const inputs = wrapper.findAll('input')
    await inputs[0].setValue('')
    await inputs[1].setValue('')
    await inputs[2].setValue('')

    const childComponent = wrapper.findComponent(TradeDataTable)
    const emissions = childComponent.emitted('update')!
    expect(emissions[0][0]).toEqual({ risk: null })
    expect(emissions[1][0]).toEqual({ pnl: null })
    expect(emissions[2][0]).toEqual({ rr: null })
  })
})
