import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import TradeSummaryCard from '../../components/TradeSummaryCard.vue'

describe('TradeSummaryCard', () => {
  const mockTrade = {
    id: '1',
    pair: 'BTC/USD',
    direction: 'Long',
    market: 'Crypto',
    status: 'Open',
    date: '2026-01-11',
  }

  it('renders trade details correctly', () => {
    const wrapper = mount(TradeSummaryCard, {
      props: { trade: mockTrade },
    })

    expect(wrapper.text()).toContain('BTC/USD')
    expect(wrapper.text()).toContain('Open')
    expect(wrapper.text()).toContain('2026-01-11')
  })

  it('renders outcome arrow for closed trades', () => {
    const wrapper = mount(TradeSummaryCard, {
      props: {
        trade: {
          id: '1',
          status: 'Closed',
          pnl: 100,
          pair: 'BTC/USD',
        },
      },
    })

    expect(wrapper.find('svg.text-emerald-400').exists()).toBe(true)

    const lossWrapper = mount(TradeSummaryCard, {
      props: {
        trade: {
          id: '2',
          status: 'Closed',
          pnl: -50,
          pair: 'ETH/USD',
        },
      },
    })
    expect(lossWrapper.find('svg.text-rose-400').exists()).toBe(true)
  })

  it('applies correct classes for Status', () => {
    const wrapper = mount(TradeSummaryCard, {
      props: {
        trade: {
          id: '1',
          pair: 'BTC/USD',
          direction: 'Long',
          status: 'Open',
        },
      },
    })

    const statusText = wrapper.find('.text-emerald-400')
    expect(statusText.exists()).toBe(true)
  })

  it('falls back to createdAt date prefix when date is omitted', () => {
    const wrapper = mount(TradeSummaryCard, {
      props: {
        trade: {
          id: '1',
          pair: 'ETH/USD',
          createdAt: '2025-01-01T14:30:00.000Z',
        },
      },
    })

    expect(wrapper.text()).toContain('2025-01-01')
  })

  it('emits delete event when delete button is clicked', async () => {
    const wrapper = mount(TradeSummaryCard, {
      props: { trade: mockTrade },
    })

    await wrapper.find('button[aria-label="More options"]').trigger('click')

    const deleteBtn = wrapper.find('button.text-error')
    expect(deleteBtn.exists()).toBe(true)
    await deleteBtn.trigger('click')

    expect(wrapper.emitted().delete).toBeTruthy()
    expect(wrapper.emitted().delete[0]).toEqual(['1'])
  })
})
