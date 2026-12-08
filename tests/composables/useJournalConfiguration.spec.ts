import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import { useJournalConfiguration } from '../../composables/useJournalConfiguration'
import { useSessionContext } from '../../composables/useSessionContext'
import { DEFAULT_TRADE_FORM_CHIPS } from '../../utils/journalConfiguration'

const mockFetch = vi.fn()
vi.stubGlobal('$fetch', mockFetch)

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

describe('useJournalConfiguration Composable', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    stateStore.clear()
  })

  it('initializes with empty canonical state', () => {
    const { configuration, categories, panels, visibleTradeFormChips, strategyChecklists, isLoading } =
      useJournalConfiguration()
    expect(configuration.value).toEqual({
      categories: [],
      panels: [],
      visibleTradeFormChips: [...DEFAULT_TRADE_FORM_CHIPS],
      strategyChecklists: {},
    })
    expect(categories.value).toEqual([])
    expect(panels.value).toEqual([])
    expect(visibleTradeFormChips.value).toEqual([...DEFAULT_TRADE_FORM_CHIPS])
    expect(strategyChecklists.value).toEqual({})
    expect(isLoading.value).toBe(false)
  })

  it('loads and normalizes configuration from /api/configuration and marks reauth on 401', async () => {
    mockFetch.mockResolvedValueOnce({
      categories: [{ id: 'Strategies', values: ['Breakout'] }],
      chip_layout: {
        panels: [{ id: 'p1', title: 'Execution', chip_ids: ['Strategies'] }],
        visibleTradeFormChips: ['Strategies'],
      },
      strategyChecklists: {
        Breakout: { rules: [{ description: 'Rule 1', weight: 10, isMandatory: true }], tiers: [] },
      },
    })

    const { loadConfiguration, categories, panels, visibleTradeFormChips, strategyChecklists } =
      useJournalConfiguration()
    await loadConfiguration()

    expect(mockFetch).toHaveBeenCalledWith('/api/configuration')
    expect(categories.value).toEqual([{ id: 'Strategies', values: ['Breakout'] }])
    expect(panels.value).toEqual([{ id: 'p1', title: 'Execution', categories: ['Strategies'] }])
    expect(visibleTradeFormChips.value).toEqual(['Strategies'])
    expect(strategyChecklists.value.Breakout.rules).toHaveLength(1)

    const session = useSessionContext()
    session.sessionContext.value = {
      mode: 'user',
      user: { email: 'trader@gmail.com', isGuest: false },
      activeSpreadsheetId: 'sheet-1',
      canPersist: true,
      canUploadMedia: true,
      needsReauth: false,
      needsJournalSetup: false,
    }
    mockFetch.mockRejectedValueOnce(Object.assign(new Error('Unauthorized'), { statusCode: 401 }))
    await loadConfiguration(true)
    expect(session.needsReauth.value).toBe(true)
  })

  it('saves unified configuration, cascades category deletions, and guards unready user sessions', async () => {
    const session = useSessionContext()
    session.sessionContext.value = {
      mode: 'user',
      user: { email: 'trader@gmail.com', isGuest: false },
      activeSpreadsheetId: 'sheet-1',
      canPersist: true,
      canUploadMedia: true,
      needsReauth: false,
      needsJournalSetup: false,
    }

    const { configuration, deleteCategory, saveChecklist, panels, visibleTradeFormChips, strategyChecklists } =
      useJournalConfiguration()

    configuration.value = {
      categories: [
        { id: 'Strategies', values: ['Breakout'] },
        { id: 'Emotions', values: ['Calm'] },
      ],
      panels: [{ id: 'p1', title: 'Main', categories: ['Strategies', 'Emotions'] }],
      visibleTradeFormChips: ['Strategies', 'Emotions'],
      strategyChecklists: {
        Default: { rules: [], tiers: [] },
        Breakout: { rules: [{ description: 'Trend', weight: 5, isMandatory: true }], tiers: [] },
      },
    }

    mockFetch.mockImplementation(async (_url, opts) => ({
      success: true,
      persisted: true,
      configuration: opts.body,
    }))

    await deleteCategory('Strategies')
    expect(mockFetch).toHaveBeenCalledWith('/api/configuration', {
      method: 'PUT',
      body: {
        categories: [{ id: 'Emotions', values: ['Calm'] }],
        panels: [{ id: 'p1', title: 'Main', categories: ['Emotions'] }],
        visibleTradeFormChips: ['Emotions'],
        strategyChecklists: {
          Default: { rules: [], tiers: [] },
        },
      },
    })
    expect(panels.value[0].categories).toEqual(['Emotions'])
    expect(visibleTradeFormChips.value).toEqual(['Emotions'])
    expect(strategyChecklists.value).not.toHaveProperty('Breakout')

    await saveChecklist('Default', [{ description: 'Risk defined', weight: 10, isMandatory: true }], [{ label: 'A', threshold: 10 }])
    expect(strategyChecklists.value.Default.rules[0].description).toBe('Risk defined')

    // Blocks saving when user has no active Journal
    session.sessionContext.value = {
      ...session.sessionContext.value,
      activeSpreadsheetId: null,
      needsJournalSetup: true,
    }
    await expect(saveChecklist('Default', [], [])).rejects.toThrow(/No active Journal/i)
  })
})
