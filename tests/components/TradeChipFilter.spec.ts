import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import TradeChipFilter from '../../components/TradeChipFilter.vue'
import type { ChipCategory } from '~/types'

const categories: ChipCategory[] = [
  { id: 'Strategies', values: ['Breakout', 'Pullback'] },
  { id: 'Timeframe', values: ['1h', '4h'] },
]

describe('TradeChipFilter', () => {
  it('renders categories and chips, emits toggle and matchMode updates, and supports Clear', async () => {
    const wrapper = mount(TradeChipFilter, {
      props: {
        categories,
        selectedChips: { Strategies: ['Breakout'] },
        matchMode: 'AND',
      },
    })

    expect(wrapper.text()).toContain('Chips')
    expect(wrapper.text()).toContain('1')

    // Open chip drawer
    await wrapper.find('[data-testid="chip-filter-toggle"]').trigger('click')
    expect(wrapper.text()).toContain('Strategies')
    expect(wrapper.text()).toContain('Timeframe')
    expect(wrapper.text()).toContain('Pullback')

    // Toggle a chip option
    const pullbackBtn = wrapper.findAll('button').find(b => b.text().trim() === 'Pullback')
    expect(pullbackBtn).toBeDefined()
    await pullbackBtn!.trigger('click')
    expect(wrapper.emitted('toggle')).toEqual([['Strategies', 'Pullback']])

    // Switch AND -> OR mode
    await wrapper.find('[data-testid="chip-match-or"]').trigger('click')
    expect(wrapper.emitted('update:matchMode')).toEqual([['OR']])

    // Clear active filters
    await wrapper.find('[data-testid="chip-filter-clear"]').trigger('click')
    expect(wrapper.emitted('clear')).toEqual([[]])
  })

  it('shows active chip badges when collapsed so users can see and remove active filters', async () => {
    const wrapper = mount(TradeChipFilter, {
      props: {
        categories,
        selectedChips: { Timeframe: ['1h'] },
        matchMode: 'OR',
      },
    })

    // Collapsed by default, still displays active chip summary badge
    const removeBadge = wrapper.find('[data-testid="active-chip-Timeframe-1h"]')
    expect(removeBadge.exists()).toBe(true)
    await removeBadge.trigger('click')
    expect(wrapper.emitted('toggle')).toEqual([['Timeframe', '1h']])
  })
})
