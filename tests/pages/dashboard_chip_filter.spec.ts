import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { h, nextTick, ref, Suspense, defineComponent } from 'vue'
import Dashboard from '../../pages/dashboard.vue'
import TradeList from '../../components/TradeList.vue'
import TradeStats from '../../components/TradeStats.vue'
import type { ChipCategory, Trade } from '~/types'

const mockTradesData = ref<Trade[]>([])
const mockCategories = ref<ChipCategory[]>([
  { id: 'Strategies', values: ['Breakout', 'Pullback'] },
  { id: 'Timeframe', values: ['1h', '4h'] },
])

vi.stubGlobal('useFetch', vi.fn().mockImplementation((url) => {
  if (url === '/api/trades') {
    return { data: mockTradesData, refresh: vi.fn(), pending: ref(false) }
  }
  return { data: ref([]), refresh: vi.fn(), pending: ref(false) }
}))

vi.mock('~/composables/useUI', () => ({
  useUI: () => ({
    sidebarWidth: ref(200),
    activeTab: ref('journal'),
  }),
}))

vi.mock('~/composables/useJournalConfiguration', () => ({
  useJournalConfiguration: () => ({
    categories: mockCategories,
    panels: ref([]),
    isLoading: ref(false),
    loadConfiguration: vi.fn(),
    resetConfiguration: vi.fn(),
  }),
}))

const stateStore = new Map<string, ReturnType<typeof ref>>()
vi.stubGlobal('useState', vi.fn((key: string, init?: () => unknown) => {
  if (!stateStore.has(key)) {
    stateStore.set(key, ref(init ? init() : null))
  }
  return stateStore.get(key)
}))

vi.stubGlobal('useUserSession', vi.fn().mockReturnValue({
  user: ref({ email: 'test@example.com' }),
  clear: vi.fn(),
}))

vi.stubGlobal('$fetch', vi.fn())
vi.mock('~/composables/useDuration', () => ({
  useDuration: () => ({ getDuration: () => '1d', formatDuration: (v: unknown) => String(v) }),
}))

function makeTrade(overrides: Partial<Trade> = {}): Trade {
  return {
    id: '1',
    createdAt: '2026-01-10T10:00:00.000Z',
    pair: 'BTC/USD',
    direction: 'Long',
    market: 'Crypto',
    status: 'Closed',
    date: '2026-01-10',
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

const mountDashboard = () => {
  return mount(defineComponent({
    render() {
      return h(Suspense, null, {
        default: h(Dashboard),
        fallback: h('div', 'Loading...'),
      })
    },
  }), {
    global: {
      components: {
        TradeList,
        TradeStats,
      },
      stubs: {
        TradeForm: true,
        TradeDataTable: true,
        ChipPanel: true,
        TradeScreenshots: true,
        TradeReview: true,
        AnalyticsDashboard: true,
        CollapsibleSection: { template: '<div><slot /></div>' },
        SaveControls: true,
        FloatingChecklist: true,
        DeleteConfirmationModal: true,
        CalendarRange: true,
        NuxtLink: true,
      },
    },
  })
}

describe('Dashboard Chip Filter & Total PnL', () => {
  beforeEach(() => {
    stateStore.clear()
    mockTradesData.value = [
      makeTrade({
        id: '1',
        pair: 'BTC/USD',
        status: 'Closed',
        pnl: 300,
        tags: { Strategies: ['Breakout'], Timeframe: ['1h'] },
      }),
      makeTrade({
        id: '2',
        pair: 'ETH/USD',
        status: 'Closed',
        pnl: -100,
        tags: { Strategies: ['Pullback'], Timeframe: ['1h'] },
      }),
      makeTrade({
        id: '3',
        pair: 'SOL/USD',
        status: 'Closed',
        pnl: 200,
        tags: { Strategies: ['Breakout'], Timeframe: ['4h'] },
      }),
      makeTrade({
        id: '4',
        pair: 'XRP/USD',
        status: 'Open',
        pnl: 999,
        tags: { Strategies: ['Breakout'], Timeframe: ['1h'] },
      }),
    ]
  })

  it('filters Total PnL and trade list on dashboard using AND/OR chip matching', async () => {
    const wrapper = mountDashboard()
    await flushPromises()
    await nextTick()

    // Baseline: 3 closed trades (300 - 100 + 200 = 400.00, Open 999 excluded)
    expect(wrapper.text()).toContain('400.00')

    // Open chip filter bar and select Breakout + 1h (default AND mode)
    await wrapper.find('[data-testid="chip-filter-toggle"]').trigger('click')
    await nextTick()

    const findChipBtn = (label: string) =>
      wrapper.findAll('button').find(b => b.text().trim() === label)

    await findChipBtn('Breakout')?.trigger('click')
    await findChipBtn('1h')?.trigger('click')
    await nextTick()

    // AND mode: only Trade 1 (closed +300) + Trade 4 (open) match => Total PnL 300.00
    expect(wrapper.text()).toContain('300.00')
    expect(wrapper.text()).not.toContain('ETH/USD')
    expect(wrapper.text()).not.toContain('SOL/USD')

    // Switch to OR mode: Trades 1, 2, 3 (closed) match => Total PnL 400.00, ETH/USD and SOL/USD visible
    await wrapper.find('[data-testid="chip-match-or"]').trigger('click')
    await nextTick()

    expect(wrapper.text()).toContain('400.00')
    expect(wrapper.text()).toContain('ETH/USD')
    expect(wrapper.text()).toContain('SOL/USD')

    // Filtering down to 0 matches in AND mode still shows TradeStats Total PnL 0.00
    await wrapper.find('[data-testid="chip-match-and"]').trigger('click')
    await findChipBtn('Pullback')?.trigger('click')
    await nextTick()

    expect(wrapper.text()).toContain('0.00')

    // Clear restores all trades cleanly
    await wrapper.find('[data-testid="chip-filter-clear"]').trigger('click')
    await nextTick()

    expect(wrapper.text()).toContain('400.00')
  })
})
