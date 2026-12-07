import { computed, getCurrentScope, onScopeDispose, ref, type ComputedRef, type Ref } from 'vue'
import type { Trade, TradePatch } from '~/types'
import { useSessionContext } from '~/composables/useSessionContext'
import { useToast } from '~/composables/useToast'
import {
  useTrades,
  type ChipFilterSelection,
  type ChipMatchMode,
  type FilterPeriod,
  type SortDir,
  type SortField,
} from '~/composables/useTrades'

export type SaveMode = 'auto' | 'manual' | 'navigation'

export interface WorkspaceToastMessage {
  title: string
  message: string
  type: 'success' | 'error'
}

export interface CreateTradeWorkspaceOptions {
  trades: Ref<Trade[]>
  selectedTradeId?: Ref<string | null>
  debounceMs?: number
  now?: () => Date
  saveBatch: (tradesToSave: Trade[]) => Promise<{ count: number; trades?: Trade[] }>
  deleteById: (tradeId: string) => Promise<void>
  onNotify?: (toast: WorkspaceToastMessage) => void
  confirmDiscard?: () => boolean
}

export interface TradeWorkspace {
  saveMode: Ref<SaveMode>
  dirtyTradeIds: ComputedRef<ReadonlySet<string>>
  isDirty: ComputedRef<boolean>
  isLoading: Ref<boolean>
  isDeleting: Ref<boolean>
  selectedTradeId: Ref<string | null>
  activeTrade: ComputedRef<Trade | undefined>
  analyticsTrades: ComputedRef<Trade[]>
  filterPeriod: Ref<FilterPeriod>
  startDate: Ref<string>
  endDate: Ref<string>
  customRangeLabel: ComputedRef<string>
  sortBy: Ref<SortField>
  sortDir: Ref<SortDir>
  selectedChips: Ref<ChipFilterSelection>
  chipMatchMode: Ref<ChipMatchMode>
  activeChipCount: ComputedRef<number>
  toggleChipFilter: (category: string, value: string) => void
  clearChipFilters: () => void
  filteredTrades: ComputedRef<Trade[]>
  updateTrade: (tradeId: string, fieldsToUpdate: TradePatch) => boolean
  updateActiveTrade: (fieldsToUpdate: TradePatch) => boolean
  setChecklistValidity: (isValid: boolean, tradeId?: string | null) => void
  selectTrade: (nextId: string | null) => Promise<boolean>
  triggerSave: () => Promise<boolean>
  deleteTrade: (tradeId: string) => Promise<void>
  handleBeforeJournalSwitch: () => Promise<boolean>
  resetForJournalSwitch: () => void
  dispose: () => void
}

const ARRAY_PATCH_KEYS = [
  'beforePictures',
  'afterPictures',
  'checklistRulesChecked',
  'mentalGame',
  'tacticalSkill',
] as const

type ArrayPatchKey = (typeof ARRAY_PATCH_KEYS)[number]

const SCALAR_PATCH_KEYS = [
  'createdAt',
  'pair',
  'direction',
  'market',
  'status',
  'date',
  'exitDate',
  'entryPrice',
  'exitPrice',
  'size',
  'pnl',
  'risk',
  'rr',
  'mae',
  'mfe',
  'beforeJournal',
  'duringJournal',
  'afterJournal',
  'reviewJournal',
  'checklistScore',
  'tier',
  'rulesFollowed',
  'mentalCategory',
  'tacticalCategory',
  'session',
] as const

function isArrayPatchKey(key: string): key is ArrayPatchKey {
  return (ARRAY_PATCH_KEYS as readonly string[]).includes(key)
}

function formatCanonicalDate(date: Date): string {
  const yyyy = date.getFullYear()
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function areStringArraysEqual(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  const left = a ?? []
  const right = b ?? []
  if (left.length !== right.length) return false
  return left.every((val, index) => val === right[index])
}

function areTagsEqual(
  currentTags: Record<string, string[]> | undefined,
  nextTags: Record<string, string[]> | undefined
): boolean {
  const left = currentTags ?? {}
  const right = nextTags ?? {}
  const keys = new Set([...Object.keys(left), ...Object.keys(right)])
  for (const key of keys) {
    if (!areStringArraysEqual(left[key], right[key])) return false
  }
  return true
}

function findStatusTagKey(tags: Record<string, string[]> | undefined): string | undefined {
  if (!tags) return undefined
  return Object.keys(tags).find(key => key.trim().toLowerCase() === 'status')
}

function extractChangedStatusFromTags(
  currentTags: Record<string, string[]> | undefined,
  incomingTags: Record<string, string[]>
): string | undefined {
  const nextStatusKey = findStatusTagKey(incomingTags)
  if (!nextStatusKey) return undefined

  const prevStatusKey = findStatusTagKey(currentTags)
  const prevValues = prevStatusKey ? currentTags?.[prevStatusKey] ?? [] : []
  const nextValues = incomingTags[nextStatusKey] ?? []
  if (areStringArraysEqual(prevValues, nextValues)) return undefined

  const addedValue = nextValues.find(val => !prevValues.includes(val))
  const resolved = (addedValue ?? nextValues[nextValues.length - 1] ?? '').trim()
  return resolved || undefined
}

function deriveTradeMutation(
  currentTrade: Trade,
  fieldsToUpdate: TradePatch,
  nowFn: () => Date
): { nextPatch: TradePatch; mergedTags: Record<string, string[]> | undefined } {
  const nextPatch: TradePatch = { ...fieldsToUpdate }

  let mergedTags: Record<string, string[]> | undefined
  if (fieldsToUpdate.tags === null) {
    mergedTags = {}
  } else if (fieldsToUpdate.tags !== undefined) {
    mergedTags = { ...(currentTrade.tags || {}), ...fieldsToUpdate.tags }
  }

  if (nextPatch.status === undefined && fieldsToUpdate.tags && fieldsToUpdate.tags !== null) {
    const tagStatus = extractChangedStatusFromTags(currentTrade.tags, fieldsToUpdate.tags)
    if (tagStatus) {
      nextPatch.status = tagStatus
    }
  } else if (nextPatch.status && currentTrade.tags) {
    const existingStatusKey = findStatusTagKey(mergedTags ?? currentTrade.tags)
    if (existingStatusKey) {
      mergedTags = {
        ...(mergedTags ?? currentTrade.tags),
        [existingStatusKey]: [String(nextPatch.status)],
      }
    }
  }

  if (nextPatch.status !== undefined && nextPatch.status !== null) {
    const newStatus = String(nextPatch.status).trim().toLowerCase()
    const oldStatus = String(currentTrade.status || '').trim().toLowerCase()

    if (newStatus !== oldStatus && newStatus !== 'open') {
      const hasExplicitExitInPatch =
        nextPatch.exitDate !== undefined &&
        nextPatch.exitDate !== null &&
        String(nextPatch.exitDate).trim() !== ''
      const hasExistingExit = Boolean(currentTrade.exitDate && String(currentTrade.exitDate).trim() !== '')

      if (!hasExplicitExitInPatch && !hasExistingExit) {
        nextPatch.exitDate = formatCanonicalDate(nowFn())
      }
    }
  }

  return { nextPatch, mergedTags }
}

function hasEffectiveTradeChanges(
  currentTrade: Trade,
  nextPatch: TradePatch,
  mergedTags: Record<string, string[]> | undefined
): boolean {
  if (mergedTags !== undefined && !areTagsEqual(currentTrade.tags, mergedTags)) {
    return true
  }

  for (const key of ARRAY_PATCH_KEYS) {
    const nextVal = nextPatch[key]
    if (nextVal === undefined) continue
    const normalizedNext = Array.isArray(nextVal) ? nextVal : []
    if (!areStringArraysEqual(currentTrade[key], normalizedNext)) return true
  }

  for (const key of SCALAR_PATCH_KEYS) {
    if (!(key in nextPatch)) continue
    const prevValue = currentTrade[key]
    const nextValue = nextPatch[key]
    if (nextValue === undefined) continue
    // Allow explicit null clears for previously set scalar fields while ignoring unset -> null no-ops
    if (nextValue === null && prevValue === undefined) continue
    if (prevValue !== nextValue) return true
  }

  return false
}

function buildUpdatedTrade(
  currentTrade: Trade,
  nextPatch: TradePatch,
  mergedTags: Record<string, string[]> | undefined
): Trade {
  const next: Trade = {
    ...currentTrade,
    tags: mergedTags !== undefined ? mergedTags : currentTrade.tags,
  }

  for (const key of ARRAY_PATCH_KEYS) {
    const val = nextPatch[key]
    if (val === undefined) continue
    next[key] = Array.isArray(val) ? [...val] : []
  }

  const normalizedRecord: Record<string, unknown> = {}
  for (const [key, val] of Object.entries(nextPatch)) {
    if (key === 'tags' || isArrayPatchKey(key)) continue
    normalizedRecord[key] = val === undefined ? undefined : val
  }

  return Object.assign(next, normalizedRecord)
}

/**
 * Deep client trade workspace coordinator owning mutation derivation (`Exit Date`),
 * checklist gating, dirty tracking, serialized in-flight saves, debounced auto-save
 * flushing on navigation/journal switching, filtering/sorting, and deletion.
 */
export function createTradeWorkspace(options: CreateTradeWorkspaceOptions): TradeWorkspace {
  const debounceMs = options.debounceMs ?? 500
  const nowFn = options.now ?? (() => new Date())
  const selectedTradeId = options.selectedTradeId ?? ref<string | null>(null)
  const saveMode = ref<SaveMode>('manual')
  const dirtyTradeIdsState = ref(new Set<string>())
  const dirtyTradeIds = computed<ReadonlySet<string>>(() => dirtyTradeIdsState.value)
  const isDirty = computed(() => dirtyTradeIdsState.value.size > 0)
  const isLoading = ref(false)
  const isDeleting = ref(false)
  const checklistValidityByTrade = new Map<string, boolean>()
  const tradeRevisions = new Map<string, number>()

  let debounceTimer: ReturnType<typeof setTimeout> | null = null
  let inFlightSave: Promise<boolean> | null = null

  const {
    filterPeriod,
    startDate,
    endDate,
    customRangeLabel,
    sortBy,
    sortDir,
    selectedChips,
    chipMatchMode,
    activeChipCount,
    toggleChipFilter,
    clearChipFilters,
    filteredTrades,
  } = useTrades(options.trades)

  const activeTrade = computed(() =>
    filteredTrades.value.find(t => String(t.id) === String(selectedTradeId.value))
  )

  const analyticsTrades = computed(() => {
    if (!activeTrade.value?.pair) return filteredTrades.value
    const currentPair = activeTrade.value.pair.toLowerCase()
    return filteredTrades.value.filter(t => (t.pair || '').toLowerCase() === currentPair)
  })

  const clearPendingDebounce = () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer)
      debounceTimer = null
    }
  }

  const replaceDirtySet = (mutate: (next: Set<string>) => void) => {
    const next = new Set(dirtyTradeIdsState.value)
    mutate(next)
    dirtyTradeIdsState.value = next
  }

  const executeSavePass = async (): Promise<boolean> => {
    while (dirtyTradeIdsState.value.size > 0) {
      clearPendingDebounce()
      const targetIds = new Set(dirtyTradeIdsState.value)
      const snapshotRevisions = new Map<string, number>()
      for (const id of targetIds) {
        snapshotRevisions.set(id, tradeRevisions.get(id) ?? 0)
      }

      const tradesToSave = options.trades.value.filter(t => targetIds.has(String(t.id)))
      if (tradesToSave.length === 0) {
        replaceDirtySet(set => {
          for (const id of targetIds) set.delete(id)
        })
        continue
      }

      const invalidTrade = tradesToSave.find(t => checklistValidityByTrade.get(String(t.id)) === false)
      if (invalidTrade) {
        options.onNotify?.({
          title: 'Validation Error',
          message: `Trade ${invalidTrade.pair || 'entry'} is missing mandatory checklist rules.`,
          type: 'error',
        })
        throw new Error('Checklist validation failed')
      }

      isLoading.value = true
      try {
        const result = await options.saveBatch(tradesToSave)
        if (Array.isArray(result.trades)) {
          const updatedById = new Map<string, Trade>()
          for (const returned of result.trades) {
            const key = String(returned.id)
            if ((tradeRevisions.get(key) ?? 0) === snapshotRevisions.get(key)) {
              updatedById.set(key, returned)
            }
          }
          if (updatedById.size > 0) {
            options.trades.value = options.trades.value.map(
              trade => updatedById.get(String(trade.id)) ?? trade
            )
          }
        }

        replaceDirtySet(set => {
          for (const id of targetIds) {
            if ((tradeRevisions.get(id) ?? 0) === snapshotRevisions.get(id)) {
              set.delete(id)
            }
          }
        })

        options.onNotify?.({
          title: 'Success',
          message: `${result.count} trade(s) saved`,
          type: 'success',
        })
      } catch (error: unknown) {
        options.onNotify?.({
          title: 'Error',
          message: 'Failed to save trades',
          type: 'error',
        })
        throw error
      } finally {
        isLoading.value = false
      }
    }

    return true
  }

  const triggerSave = async (): Promise<boolean> => {
    clearPendingDebounce()
    if (inFlightSave) {
      await inFlightSave.catch(() => {
        // Previous save error was surfaced already; re-evaluate any remaining dirty revisions below
      })
    }
    if (dirtyTradeIdsState.value.size === 0) return true

    const run = executeSavePass().finally(() => {
      if (inFlightSave === run) {
        inFlightSave = null
      }
    })
    inFlightSave = run
    return run
  }

  const scheduleAutoSave = () => {
    if (saveMode.value !== 'auto') return
    clearPendingDebounce()
    debounceTimer = setTimeout(() => {
      debounceTimer = null
      if (saveMode.value === 'auto' && isDirty.value) {
        void triggerSave().catch(() => {
          // Validation / network errors already surfaced via onNotify and dirty IDs remain preserved
        })
      }
    }, debounceMs)
  }

  const updateTrade = (tradeId: string, fieldsToUpdate: TradePatch): boolean => {
    const key = String(tradeId)
    const index = options.trades.value.findIndex(t => String(t.id) === key)
    if (index === -1) return false

    const currentTrade = options.trades.value[index]
    const { nextPatch, mergedTags } = deriveTradeMutation(currentTrade, fieldsToUpdate, nowFn)
    if (!hasEffectiveTradeChanges(currentTrade, nextPatch, mergedTags)) {
      return false
    }

    const updatedTrade = buildUpdatedTrade(currentTrade, nextPatch, mergedTags)
    options.trades.value = options.trades.value.map((trade, i) =>
      i === index ? updatedTrade : trade
    )

    tradeRevisions.set(key, (tradeRevisions.get(key) ?? 0) + 1)
    replaceDirtySet(set => set.add(key))
    scheduleAutoSave()
    return true
  }

  const updateActiveTrade = (fieldsToUpdate: TradePatch): boolean => {
    if (!selectedTradeId.value) return false
    return updateTrade(selectedTradeId.value, fieldsToUpdate)
  }

  const setChecklistValidity = (isValid: boolean, tradeId = selectedTradeId.value) => {
    if (!tradeId) return
    checklistValidityByTrade.set(String(tradeId), isValid)
  }

  const flushOnNavigate = async () => {
    clearPendingDebounce()
    if (inFlightSave) {
      await inFlightSave
    }
    if ((saveMode.value === 'auto' || saveMode.value === 'navigation') && isDirty.value) {
      await triggerSave()
    }
  }

  const selectTrade = async (nextId: string | null): Promise<boolean> => {
    if (String(selectedTradeId.value ?? '') === String(nextId ?? '')) return false
    await flushOnNavigate()
    selectedTradeId.value = nextId
    return true
  }

  const deleteTrade = async (tradeId: string): Promise<void> => {
    const key = String(tradeId)
    clearPendingDebounce()
    if (inFlightSave) {
      await inFlightSave.catch(() => {
        // Continue deletion if prior unrelated save failed
      })
    }

    isDeleting.value = true
    try {
      await options.deleteById(key)
      options.onNotify?.({ title: 'Deleted', message: 'Trade removed', type: 'success' })
      options.trades.value = options.trades.value.filter(t => String(t.id) !== key)
      checklistValidityByTrade.delete(key)
      tradeRevisions.delete(key)
      replaceDirtySet(set => set.delete(key))
      if (String(selectedTradeId.value ?? '') === key) {
        selectedTradeId.value = options.trades.value[0]?.id?.toString() || null
      }
    } catch (error: unknown) {
      options.onNotify?.({ title: 'Error', message: 'Failed to delete trade', type: 'error' })
      throw error
    } finally {
      isDeleting.value = false
    }
  }

  const handleBeforeJournalSwitch = async (): Promise<boolean> => {
    clearPendingDebounce()
    if (inFlightSave) {
      try {
        await inFlightSave
      } catch {
        return false
      }
    }
    if (!isDirty.value) return true

    if (saveMode.value === 'auto' || saveMode.value === 'navigation') {
      try {
        await triggerSave()
        return true
      } catch {
        return false
      }
    }

    const discard = options.confirmDiscard ? options.confirmDiscard() : false
    if (discard) {
      replaceDirtySet(set => set.clear())
    }
    return discard
  }

  const resetForJournalSwitch = () => {
    clearPendingDebounce()
    checklistValidityByTrade.clear()
    tradeRevisions.clear()
    replaceDirtySet(set => set.clear())
    clearChipFilters()
    selectedTradeId.value = null
  }

  const dispose = () => {
    clearPendingDebounce()
  }

  if (getCurrentScope()) {
    onScopeDispose(dispose)
  }

  return {
    saveMode,
    dirtyTradeIds,
    isDirty,
    isLoading,
    isDeleting,
    selectedTradeId,
    activeTrade,
    analyticsTrades,
    filterPeriod,
    startDate,
    endDate,
    customRangeLabel,
    sortBy,
    sortDir,
    selectedChips,
    chipMatchMode,
    activeChipCount,
    toggleChipFilter,
    clearChipFilters,
    filteredTrades,
    updateTrade,
    updateActiveTrade,
    setChecklistValidity,
    selectTrade,
    triggerSave,
    deleteTrade,
    handleBeforeJournalSwitch,
    resetForJournalSwitch,
    dispose,
  }
}

/**
 * Nuxt composable binding TradeWorkspace to shared SessionContext selection,
 * Toast notifications, and the `/api/trades` batch/delete HTTP endpoints.
 */
export function useTradeWorkspace(options: { trades: Ref<Trade[]> }): TradeWorkspace {
  const { selectedTradeId } = useSessionContext()
  const { addToast } = useToast()

  return createTradeWorkspace({
    trades: options.trades,
    selectedTradeId,
    onNotify: toast => addToast(toast),
    confirmDiscard: () =>
      typeof window !== 'undefined' && typeof window.confirm === 'function'
        ? window.confirm('You have unsaved changes in this Journal. Switch Journals and discard unsaved edits?')
        : false,
    saveBatch: async tradesToSave =>
      $fetch<{ success: boolean; count: number; trades?: Trade[] }>('/api/trades/batch', {
        method: 'PUT',
        body: tradesToSave,
      }),
    deleteById: async tradeId => {
      await $fetch('/api/trades', {
        method: 'DELETE',
        query: { id: tradeId },
      })
    },
  })
}
