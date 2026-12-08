import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, Suspense, nextTick, ref } from 'vue'
import Combobox from '../../components/Combobox.vue'
import TradeForm from '../../components/TradeForm.vue'
import { useJournalConfiguration } from '../../composables/useJournalConfiguration'
import { useSessionContext } from '../../composables/useSessionContext'

// Mock useFetch
const useFetchMock = vi.fn().mockReturnValue({
  data: ref({ id: '99' }),
  error: ref(null),
  pending: ref(false),
  refresh: vi.fn(),
})
vi.stubGlobal('useFetch', useFetchMock)

// Mock useState
const stateStore = new Map<string, ReturnType<typeof ref>>()
vi.stubGlobal('useState', <T>(key: string, init: () => T) => {
  if (!stateStore.has(key)) {
    stateStore.set(key, ref(init()))
  }
  return stateStore.get(key)
})

vi.stubGlobal('useUserSession', () => ({
  user: ref({ email: 'trader@gmail.com', isGuest: false }),
}))

// Wrapper to handle Suspense
const mountSuspense = (component: any, props: Record<string, unknown> = {}) => {
  return mount(defineComponent({
    render() {
      return h(Suspense, null, {
        default: h(component, props),
        fallback: h('div', 'Loading...')
      })
    }
  }), {
    global: {
      components: { Combobox },
      stubs: { Teleport: true },
    },
  })
}

describe('TradeForm', () => {
  beforeEach(() => {
    stateStore.clear()
    vi.clearAllMocks()
  })
  it('renders input fields', async () => {
    const wrapper = mountSuspense(TradeForm)
    // Wait for Suspense to resolve
    await new Promise(resolve => setTimeout(resolve, 0))
    
    expect(wrapper.find('input[name="Pair"]').exists()).toBe(true)
    expect(wrapper.find('button[type="submit"]').exists()).toBe(true)
  })

  it('updates form data on input', async () => {
    const wrapper = mountSuspense(TradeForm)
    await new Promise(resolve => setTimeout(resolve, 0))
    
    const pairInput = wrapper.find('input[name="Pair"]')
    await pairInput.setValue('BTC/USD')
    
    // We need to find the actual component instance to check the form state
    const formComponent = wrapper.findComponent(TradeForm)
    expect((formComponent.vm as any).form.pair).toBe('BTC/USD')
  })

  it('renders new behavioral fields when status is Closed', async () => {
    const wrapper = mountSuspense(TradeForm)
    await new Promise(resolve => setTimeout(resolve, 0))
    const formComponent = wrapper.findComponent(TradeForm)
    
    // Set status to Closed
    ;(formComponent.vm as any).form.status = 'Closed'
    await nextTick()
    
    expect(wrapper.text()).toContain('MAE (Adverse)')
  })

  it('filters displayed tag selectors by configuration visibleTradeFormChips and guards unready session modes', async () => {
    const configApi = useJournalConfiguration()
    configApi.configuration.value = {
      categories: [
        { id: 'Strategies', values: ['Breakout'] },
        { id: 'Emotions', values: ['Calm'] },
      ],
      panels: [],
      visibleTradeFormChips: ['Strategies'],
      strategyChecklists: {},
    }

    const session = useSessionContext()
    session.sessionContext.value = {
      mode: 'user',
      user: { email: 'trader@gmail.com', isGuest: false },
      activeSpreadsheetId: null,
      canPersist: true,
      canUploadMedia: true,
      needsReauth: false,
      needsJournalSetup: true,
    }

    const wrapper = mountSuspense(TradeForm)
    await flushPromises()

    expect(wrapper.text()).toContain('Strategies')
    expect(wrapper.text()).not.toContain('Emotions')

    await wrapper.find('input[name="Pair"]').setValue('BTC/USD')
    await wrapper.find('form').trigger('submit.prevent')
    await flushPromises()

    expect(useFetchMock).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Connect or create a Journal')

    session.sessionContext.value = {
      ...session.sessionContext.value,
      mode: 'guest',
      canPersist: false,
      canUploadMedia: false,
      needsJournalSetup: false,
    }
    await wrapper.find('form').trigger('submit.prevent')
    await flushPromises()
    expect(useFetchMock).toHaveBeenCalledWith('/api/trades', expect.objectContaining({ method: 'POST' }))
    expect(wrapper.text()).toContain('Live Demo Sandbox')
  })
})