import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ref } from 'vue'
import { createTradeWorkspace } from '../../composables/useTradeWorkspace'
import type { Trade } from '../../types'

function makeTrade(overrides: Partial<Trade> = {}): Trade {
  return {
    id: '1',
    createdAt: '2026-01-10T10:00:00.000Z',
    date: '2026-01-10',
    pair: 'BTC/USD',
    direction: 'Long',
    status: 'Open',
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

describe('TradeWorkspace (deep client trade editing lifecycle)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 1, 15, 12, 0, 0)) // Feb 15, 2026 local
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('auto-populates canonical Exit Date when status transitions away from Open without overwriting existing exitDate', () => {
    const trades = ref<Trade[]>([
      makeTrade({ id: '1', status: 'Open', exitDate: '' }),
      makeTrade({ id: '2', status: 'Open', exitDate: '' }),
      makeTrade({ id: '3', status: 'Open', exitDate: '' }),
      makeTrade({ id: '4', status: 'Open', exitDate: '2026-01-20' }),
    ])
    const workspace = createTradeWorkspace({
      trades,
      saveBatch: vi.fn().mockResolvedValue({ count: 0, trades: [] }),
      deleteById: vi.fn().mockResolvedValue(undefined),
    })

    // Edit originating from TradeDataTable status select
    workspace.updateTrade('1', { status: 'Closed' })
    expect(trades.value[0].status).toBe('Closed')
    expect(trades.value[0].exitDate).toBe('2026-02-15')

    // Multi-select Status chip transition picks newly selected status rather than stale Open
    workspace.updateTrade('2', { tags: { Status: ['Open'], Strategies: ['Breakout'] } })
    workspace.updateTrade('2', { tags: { Status: ['Open', 'Closed'], Strategies: ['Breakout'] } })
    expect(trades.value[1].status).toBe('Closed')
    expect(trades.value[1].exitDate).toBe('2026-02-15')

    // Editing unrelated chip afterwards must NOT revert table-edited Status back to stale tag
    workspace.updateTrade('2', { status: 'Missed' })
    workspace.updateTrade('2', { tags: { Status: ['Missed'], Strategies: ['Pullback'] } })
    expect(trades.value[1].status).toBe('Missed')

    // Explicit exitDate in patch or already on currentTrade is preserved
    workspace.updateTrade('3', { status: 'Closed', exitDate: '2026-02-01' })
    expect(trades.value[2].exitDate).toBe('2026-02-01')

    workspace.updateTrade('4', { status: 'Cancelled' })
    expect(trades.value[3].exitDate).toBe('2026-01-20')

    // Staying Open or editing unrelated fields does not synthesize Exit Date
    const t5 = makeTrade({ id: '5', status: 'Open' })
    trades.value = [...trades.value, t5]
    workspace.updateTrade('5', { duringJournal: 'Still watching' })
    expect(trades.value.find(t => t.id === '5')?.exitDate).toBeUndefined()
  })

  it('suppresses no-op updates and checklist validity changes while honoring real scalar null clears', () => {
    const trades = ref<Trade[]>([
      makeTrade({
        id: '1',
        checklistRulesChecked: ['Trend aligned'],
        checklistScore: 25,
        tier: 'A Tier',
        pnl: 100,
        tags: { Strategies: ['Breakout'] },
      }),
    ])
    const workspace = createTradeWorkspace({
      trades,
      selectedTradeId: ref('1'),
      saveBatch: vi.fn(),
      deleteById: vi.fn(),
    })

    workspace.setChecklistValidity(true, '1')
    expect(workspace.isDirty.value).toBe(false)

    // Redundant patch identical to current state
    const changed = workspace.updateActiveTrade({
      checklistRulesChecked: ['Trend aligned'],
      checklistScore: 25,
      tier: 'A Tier',
      tags: { Strategies: ['Breakout'] },
    })
    expect(changed).toBe(false)
    expect(workspace.isDirty.value).toBe(false)

    // Real null clear (e.g. clearing PNL or clearing tier/tags) marks dirty and normalizes tags
    expect(workspace.updateActiveTrade({ pnl: null })).toBe(true)
    expect(workspace.updateActiveTrade({ tier: null, tags: null })).toBe(true)
    expect(trades.value[0].tags).toEqual({})
    expect(workspace.isDirty.value).toBe(true)
  })

  it('flushes pending debounced edits on trade navigation in auto mode and waits for/preserves concurrent in-flight edits', async () => {
    const trades = ref<Trade[]>([
      makeTrade({ id: '1', duringJournal: 'Initial' }),
      makeTrade({ id: '2', pair: 'ETH/USD' }),
    ])
    let resolveFirstSave: ((res: { count: number; trades?: Trade[] }) => void) | null = null
    const saveBatch = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveFirstSave = resolve
          })
      )
      .mockImplementation(async (batch: Trade[]) => ({
        count: batch.length,
        trades: batch,
      }))

    const workspace = createTradeWorkspace({
      trades,
      selectedTradeId: ref('1'),
      debounceMs: 500,
      saveBatch,
      deleteById: vi.fn(),
    })
    workspace.saveMode.value = 'auto'

    // Edit trade 1, then immediately navigate to trade 2 BEFORE 500ms debounce expires
    workspace.updateActiveTrade({ duringJournal: 'Edited before debounce' })
    expect(saveBatch).not.toHaveBeenCalled()

    const navPromise = workspace.selectTrade('2')
    expect(saveBatch).toHaveBeenCalledTimes(1)

    // Make a newer in-flight edit on trade 1 BEFORE the first save settles
    workspace.updateTrade('1', { duringJournal: 'Newer in-flight edit' })
    resolveFirstSave!({
      count: 1,
      trades: [makeTrade({ id: '1', duringJournal: 'Stale server response' })],
    })
    await navPromise

    // Stale server response must NOT overwrite the newer edit, and the newer edit gets flushed before navigation settles
    expect(saveBatch).toHaveBeenCalledTimes(2)
    expect(trades.value[0].duringJournal).toBe('Newer in-flight edit')
    expect(workspace.isDirty.value).toBe(false)
    expect(workspace.selectedTradeId.value).toBe('2')

    // Advancing timer past debounce must NOT trigger duplicate save
    await vi.advanceTimersByTimeAsync(1000)
    expect(saveBatch).toHaveBeenCalledTimes(2)
  })

  it('supports manual, debounced auto, mode-switch cancellation, navigation aborts, and contextual analytics filtering', async () => {
    const trades = ref<Trade[]>([
      makeTrade({ id: '1', pair: 'BTC/USD', pnl: 150 }),
      makeTrade({ id: '2', pair: 'ETH/USD', pnl: -50 }),
      makeTrade({ id: '3', pair: 'BTC/USD', pnl: 80 }),
    ])
    const saveBatch = vi.fn(async (batch: Trade[]) => ({
      count: batch.length,
      trades: batch,
    }))
    const workspace = createTradeWorkspace({
      trades,
      selectedTradeId: ref('1'),
      debounceMs: 300,
      saveBatch,
      deleteById: vi.fn(),
    })

    // Contextual analytics filters by active trade pair
    expect(workspace.analyticsTrades.value.map(t => t.id)).toEqual(['1', '3'])

    // Selecting already-active trade is a no-op returning false
    expect(await workspace.selectTrade('1')).toBe(false)

    // Auto mode debounce cancelled if mode switched to manual before timer fires
    workspace.saveMode.value = 'auto'
    workspace.updateTrade('1', { duringJournal: 'Draft note' })
    workspace.saveMode.value = 'manual'
    await vi.advanceTimersByTimeAsync(400)
    expect(saveBatch).not.toHaveBeenCalled()
    expect(workspace.dirtyTradeIds.value.has('1')).toBe(true)

    // Manual save batches dirty trades together
    workspace.updateTrade('2', { duringJournal: 'ETH note' })
    await workspace.triggerSave()
    expect(saveBatch).toHaveBeenCalledTimes(1)
    expect(saveBatch.mock.calls[0][0].map((t: Trade) => t.id)).toEqual(['1', '2'])
    expect(workspace.isDirty.value).toBe(false)

    // Navigation mode aborts trade selection when validation fails
    workspace.saveMode.value = 'navigation'
    workspace.updateTrade('1', { status: 'Closed' })
    workspace.setChecklistValidity(false, '1')
    await expect(workspace.selectTrade('2')).rejects.toThrow('Checklist validation failed')
    expect(workspace.selectedTradeId.value).toBe('1')

    // Validating checklist allows navigating to null (new trade mode)
    workspace.setChecklistValidity(true, '1')
    expect(await workspace.selectTrade(null)).toBe(true)
    expect(workspace.selectedTradeId.value).toBeNull()
  })

  it('handles deleteTrade errors, resetForJournalSwitch, dispose, and Journal switch rejection cleanly', async () => {
    const trades = ref<Trade[]>([
      makeTrade({ id: '1', pair: 'BTC/USD' }),
      makeTrade({ id: '2', pair: 'ETH/USD' }),
    ])
    const saveBatch = vi.fn().mockRejectedValueOnce(new Error('Network offline'))
    const deleteById = vi
      .fn()
      .mockRejectedValueOnce(new Error('Delete failed'))
      .mockResolvedValue(undefined)
    const onNotify = vi.fn()
    const confirmDiscard = vi.fn().mockReturnValue(false)

    const workspace = createTradeWorkspace({
      trades,
      selectedTradeId: ref('1'),
      debounceMs: 300,
      saveBatch,
      deleteById,
      onNotify,
      confirmDiscard,
    })

    // Manual mode declines switch when user rejects discard
    workspace.updateTrade('1', { pnl: 90 })
    expect(await workspace.handleBeforeJournalSwitch()).toBe(false)
    expect(workspace.dirtyTradeIds.value.has('1')).toBe(true)

    // Auto mode switch returns false when save fails
    workspace.saveMode.value = 'auto'
    expect(await workspace.handleBeforeJournalSwitch()).toBe(false)
    expect(workspace.isLoading.value).toBe(false)

    // deleteTrade surfaces error and resets isDeleting cleanly on failure
    await expect(workspace.deleteTrade('1')).rejects.toThrow('Delete failed')
    expect(workspace.isDeleting.value).toBe(false)
    expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }))

    // Successful delete removes trade & clears selection/dirty state
    await workspace.deleteTrade('1')
    expect(trades.value.map(t => t.id)).toEqual(['2'])
    expect(workspace.selectedTradeId.value).toBe('2')
    expect(workspace.dirtyTradeIds.value.has('1')).toBe(false)

    // dispose cancels pending debounce timers and resetForJournalSwitch clears workspace state
    workspace.updateTrade('2', { pnl: 50 })
    workspace.dispose()
    await vi.advanceTimersByTimeAsync(500)
    expect(saveBatch).toHaveBeenCalledTimes(1)

    workspace.resetForJournalSwitch()
    expect(workspace.isDirty.value).toBe(false)
    expect(workspace.selectedTradeId.value).toBeNull()
  })

  it('filters workspace trades by chips in AND/OR modes and clears chip filters on journal switch', () => {
    const trades = ref<Trade[]>([
      makeTrade({ id: '1', pair: 'BTC/USD', pnl: 300, tags: { Strategies: ['Breakout'], Timeframe: ['1h'] } }),
      makeTrade({ id: '2', pair: 'ETH/USD', pnl: -100, tags: { Strategies: ['Pullback'], Timeframe: ['1h'] } }),
      makeTrade({ id: '3', pair: 'SOL/USD', pnl: 200, tags: { Strategies: ['Breakout'], Timeframe: ['4h'] } }),
    ])

    const workspace = createTradeWorkspace({
      trades,
      selectedTradeId: ref('1'),
      saveBatch: vi.fn().mockResolvedValue({ count: 0 }),
      deleteById: vi.fn().mockResolvedValue(undefined),
    })

    workspace.toggleChipFilter('Strategies', 'Breakout')
    workspace.toggleChipFilter('Timeframe', '1h')
    expect(workspace.activeChipCount.value).toBe(2)
    expect(workspace.filteredTrades.value.map(t => t.id)).toEqual(['1'])

    workspace.chipMatchMode.value = 'OR'
    expect(workspace.filteredTrades.value.map(t => t.id)).toEqual(['1', '2', '3'])

    workspace.resetForJournalSwitch()
    expect(workspace.activeChipCount.value).toBe(0)
    expect(workspace.selectedChips.value).toEqual({})
  })
})
