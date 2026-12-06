import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import { useSessionContext } from '~/composables/useSessionContext'
import { useJournalConfiguration } from '~/composables/useJournalConfiguration'

const stateStore = new Map<string, any>()
vi.stubGlobal('useState', <T>(key: string, init: () => T) => {
  if (!stateStore.has(key)) {
    stateStore.set(key, ref(init()))
  }
  return stateStore.get(key)
})

vi.stubGlobal('useUserSession', () => ({
  user: ref({ email: 'trader@gmail.com', isGuest: false }),
}))

const fetchMock = vi.fn()
vi.stubGlobal('$fetch', fetchMock)

describe('useSessionContext composable', () => {
  beforeEach(() => {
    stateStore.clear()
    vi.clearAllMocks()
  })

  it('loads session context and journals from server endpoints and surfaces 401 reauth state', async () => {
    fetchMock
      .mockResolvedValueOnce({
        mode: 'user',
        user: { email: 'trader@gmail.com', isGuest: false },
        activeSpreadsheetId: 'sheet-1',
        canPersist: true,
        canUploadMedia: true,
        needsReauth: false,
        needsJournalSetup: false,
      })
      .mockResolvedValueOnce({
        mode: 'user',
        activeJournalId: 'sheet-1',
        journals: [
          { id: 'sheet-1', title: 'Primary Journal', lastOpenedAt: '2026-12-03T10:00:00.000Z' },
          { id: 'sheet-2', title: 'Prop Account', lastOpenedAt: '2026-12-02T10:00:00.000Z' },
        ],
      })

    const sessionCtx = useSessionContext()
    await sessionCtx.loadSessionContext(true)

    expect(sessionCtx.mode.value).toBe('user')
    expect(sessionCtx.canPersist.value).toBe(true)
    expect(sessionCtx.activeJournalId.value).toBe('sheet-1')
    expect(sessionCtx.journals.value).toHaveLength(2)
    expect(sessionCtx.needsReauth.value).toBe(false)

    // 401 from /api/journals flips needsReauth cleanly
    fetchMock
      .mockResolvedValueOnce({
        mode: 'user',
        user: { email: 'trader@gmail.com', isGuest: false },
        activeSpreadsheetId: 'sheet-1',
        canPersist: false,
        canUploadMedia: false,
        needsReauth: false,
        needsJournalSetup: false,
      })
      .mockRejectedValueOnce(Object.assign(new Error('Unauthorized'), { statusCode: 401 }))

    await sessionCtx.loadSessionContext(true)
    expect(sessionCtx.needsReauth.value).toBe(true)
    expect(sessionCtx.sessionContext.value?.canUploadMedia).toBe(false)

    // Transient 500 error allows retrying non-forced loadSessionContext()
    stateStore.clear()
    const retryCtx = useSessionContext()
    fetchMock.mockRejectedValueOnce(Object.assign(new Error('Server down'), { statusCode: 500 }))
    await retryCtx.loadSessionContext()

    fetchMock
      .mockResolvedValueOnce({
        mode: 'guest',
        user: { email: 'guest@portfolio.demo', isGuest: true },
        activeSpreadsheetId: 'demo-sheet-1',
        canPersist: false,
        canUploadMedia: false,
        needsReauth: false,
        needsJournalSetup: false,
      })
      .mockResolvedValueOnce({
        mode: 'guest',
        activeJournalId: 'demo-sheet-1',
        journals: [{ id: 'demo-sheet-1', title: 'Live Demo Sandbox', lastOpenedAt: '2026-12-03T10:00:00.000Z' }],
      })

    await retryCtx.loadSessionContext()
    expect(retryCtx.mode.value).toBe('guest')
    expect(retryCtx.activeJournalId.value).toBe('demo-sheet-1')
  })

  it('runs before-switch flush/confirm guard, calls switch API, and resets cached configuration & selectedTradeId', async () => {
    const configApi = useJournalConfiguration()
    configApi.configuration.value = {
      categories: [{ id: 'Strategies', values: ['Breakout'] }],
      panels: [{ id: 'p1', title: 'Stale Panel', categories: ['Strategies'] }],
      visibleTradeFormChips: ['Strategies'],
      strategyChecklists: { Breakout: { rules: [], tiers: [] } },
    }

    const sessionCtx = useSessionContext()
    sessionCtx.sessionContext.value = {
      mode: 'user',
      user: { email: 'trader@gmail.com', isGuest: false },
      activeSpreadsheetId: 'sheet-1',
      canPersist: true,
      canUploadMedia: true,
      needsReauth: false,
      needsJournalSetup: false,
    }
    sessionCtx.activeJournalId.value = 'sheet-1'
    sessionCtx.selectedTradeId.value = 'trade-42'
    const initialEpoch = sessionCtx.journalSwitchEpoch.value

    // Guard returning false aborts switch before hitting backend
    const abortGuard = vi.fn().mockResolvedValue(false)
    const unregisterAbort = sessionCtx.registerBeforeJournalSwitch(abortGuard)
    const aborted = await sessionCtx.switchJournal('sheet-2')
    expect(aborted).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(sessionCtx.activeJournalId.value).toBe('sheet-1')
    expect(sessionCtx.selectedTradeId.value).toBe('trade-42')
    unregisterAbort()

    // Guard returning true proceeds, switches Journal, and clears stale state
    const flushGuard = vi.fn().mockResolvedValue(true)
    const unregisterFlush = sessionCtx.registerBeforeJournalSwitch(flushGuard)
    fetchMock.mockResolvedValueOnce({
      mode: 'user',
      activeJournalId: 'sheet-2',
      journals: [
        { id: 'sheet-2', title: 'Prop Account', lastOpenedAt: '2026-12-03T12:00:00.000Z' },
        { id: 'sheet-1', title: 'Primary Journal', lastOpenedAt: '2026-12-03T10:00:00.000Z' },
      ],
    })

    const switched = await sessionCtx.switchJournal('sheet-2')
    expect(switched).toBe(true)
    expect(flushGuard).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/api/journals/switch', {
      method: 'POST',
      body: { journalId: 'sheet-2' },
    })
    expect(sessionCtx.activeJournalId.value).toBe('sheet-2')
    expect(sessionCtx.selectedTradeId.value).toBeNull()
    expect(sessionCtx.journalSwitchEpoch.value).toBe(initialEpoch + 1)
    expect(configApi.categories.value).toEqual([])
    expect(configApi.panels.value).toEqual([])
    expect(configApi.strategyChecklists.value).toEqual({})
    unregisterFlush()
  })

  it('provisions journals via attachJournal, initializeJournal, and createJournal and resets client state', async () => {
    const sessionCtx = useSessionContext()
    sessionCtx.sessionContext.value = {
      mode: 'user',
      user: { email: 'trader@gmail.com', isGuest: false },
      activeSpreadsheetId: null,
      canPersist: true,
      canUploadMedia: true,
      needsReauth: false,
      needsJournalSetup: true,
    }

    fetchMock
      .mockResolvedValueOnce({
        mode: 'user',
        activeJournalId: 'created-1',
        journals: [{ id: 'created-1', title: 'New Futures', lastOpenedAt: '2026-12-03T13:00:00.000Z' }],
      })
      .mockResolvedValueOnce({
        mode: 'user',
        activeJournalId: 'init-1',
        journals: [
          { id: 'init-1', title: 'Clean Sheet', lastOpenedAt: '2026-12-03T13:05:00.000Z' },
          { id: 'created-1', title: 'New Futures', lastOpenedAt: '2026-12-03T13:00:00.000Z' },
        ],
      })
      .mockResolvedValueOnce({
        mode: 'user',
        activeJournalId: 'attached-1',
        journals: [
          { id: 'attached-1', title: 'Existing Sheet', lastOpenedAt: '2026-12-03T13:10:00.000Z' },
        ],
      })

    const createdOk = await sessionCtx.createJournal('New Futures')
    expect(createdOk).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith('/api/journals/create', {
      method: 'POST',
      body: { title: 'New Futures' },
    })
    expect(sessionCtx.activeJournalId.value).toBe('created-1')
    expect(sessionCtx.needsJournalSetup.value).toBe(false)

    const initOk = await sessionCtx.initializeJournal('https://docs.google.com/spreadsheets/d/init-1/edit', true)
    expect(initOk).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith('/api/journals/initialize', {
      method: 'POST',
      body: {
        sheetUrlOrId: 'https://docs.google.com/spreadsheets/d/init-1/edit',
        forceOverwrite: true,
      },
    })
    expect(sessionCtx.activeJournalId.value).toBe('init-1')

    const attachOk = await sessionCtx.attachJournal('attached-1')
    expect(attachOk).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith('/api/journals/attach', {
      method: 'POST',
      body: { sheetUrlOrId: 'attached-1' },
    })
    expect(sessionCtx.activeJournalId.value).toBe('attached-1')
  })
})
