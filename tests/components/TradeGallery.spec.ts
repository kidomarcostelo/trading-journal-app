import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import TradeGallery from '../../components/TradeGallery.vue'

describe('TradeGallery', () => {
  const mockTrades = [
    { 
      id: '1', 
      pair: 'BTC/USD', 
      beforePictures: ['https://img1.com'], 
      afterPictures: ['https://img2.com'],
      pnl: 100,
      tags: { Strategies: ['Breakout'] }
    }
  ]

  it('renders trade cards with images', () => {
    const wrapper = mount(TradeGallery, {
      props: { trades: mockTrades }
    })
    
    expect(wrapper.text()).toContain('BTC/USD')
    expect(wrapper.findAll('img').length).toBeGreaterThan(0)
  })
})
