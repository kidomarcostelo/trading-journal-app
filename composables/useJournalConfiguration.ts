import { computed } from 'vue'
import type {
  ChecklistRule,
  JournalConfiguration,
  TierThreshold,
} from '~/types'
import { getHttpErrorStatus } from '~/utils/httpErrors'
import {
  cascadeCategoryDeletion,
  cloneJournalConfiguration,
  createEmptyJournalConfiguration,
  deleteTagCategoryFromConfig,
  extractChecklistStrategies,
  normalizeJournalConfiguration,
  type RawJournalConfiguration,
} from '~/utils/journalConfiguration'
import { useSafeState } from '~/utils/nuxtState'
import { useSessionContext } from './useSessionContext'

let inFlightConfigLoad: Promise<JournalConfiguration> | null = null

export interface SaveConfigurationResult {
  configuration: JournalConfiguration
  persisted: boolean
}

/**
 * Unified Journal Configuration composable coordinating tag categories, panel layouts,
 * trade-form chip visibility, and strategy checklists with SessionContext workspace mode.
 */
export const useJournalConfiguration = () => {
  const configuration = useSafeState<JournalConfiguration>(
    'journal-configuration',
    () => createEmptyJournalConfiguration()
  )
  const isLoading = useSafeState<boolean>('journal-configuration-loading', () => false)
  const isSaving = useSafeState<boolean>('journal-configuration-saving', () => false)
  const hasLoaded = useSafeState<boolean>('journal-configuration-loaded', () => false)
  const error = useSafeState<unknown>('journal-configuration-error', () => null)

  const categories = computed(() => configuration.value.categories)
  const panels = computed(() => configuration.value.panels)
  const visibleTradeFormChips = computed(() => configuration.value.visibleTradeFormChips)
  const strategyChecklists = computed(() => configuration.value.strategyChecklists)
  const checklistStrategies = computed(() => extractChecklistStrategies(configuration.value.categories))

  const session = useSessionContext()

  const loadConfiguration = async (force = false): Promise<JournalConfiguration> => {
    if (typeof $fetch !== 'function') {
      return configuration.value
    }
    if (hasLoaded.value && !force) {
      return configuration.value
    }
    if (inFlightConfigLoad && !force) {
      return inFlightConfigLoad
    }

    const run = async (): Promise<JournalConfiguration> => {
      isLoading.value = true
      error.value = null
      try {
        const data = await $fetch<unknown>('/api/configuration')
        if (data && typeof data === 'object' && !Array.isArray(data)) {
          configuration.value = normalizeJournalConfiguration(data)
          hasLoaded.value = true
        }
      } catch (err: unknown) {
        if (getHttpErrorStatus(err) === 401) {
          session.markReauthRequired()
        }
        error.value = err
        console.error('Failed to load Journal configuration:', err)
      } finally {
        isLoading.value = false
      }
      return configuration.value
    }

    const promise = run().finally(() => {
      if (inFlightConfigLoad === promise) {
        inFlightConfigLoad = null
      }
    })
    inFlightConfigLoad = promise
    return promise
  }

  const saveConfiguration = async (
    nextInput: RawJournalConfiguration
  ): Promise<SaveConfigurationResult> => {
    if (session.needsReauth.value) {
      const authErr = new Error('Google session expired or permissions are incomplete. Please re-authenticate.')
      error.value = authErr
      throw authErr
    }
    if (session.mode.value === 'user' && session.needsJournalSetup.value) {
      const setupErr = new Error('No active Journal selected. Please connect or create a Journal in Settings.')
      error.value = setupErr
      throw setupErr
    }

    isSaving.value = true
    error.value = null
    try {
      const previous = configuration.value
      let candidate = normalizeJournalConfiguration(nextInput)

      // Enforce category deletion cascades locally before sending
      const nextIds = new Set(candidate.categories.map(c => c.id.trim()))
      const removed = previous.categories.filter(c => !nextIds.has(c.id.trim()))
      if (removed.length > 0) {
        candidate = cascadeCategoryDeletion(candidate, removed)
      }

      if (typeof $fetch === 'function') {
        const response = await $fetch<{
          success?: boolean
          persisted?: boolean
          configuration?: JournalConfiguration
        }>('/api/configuration', {
          method: 'PUT',
          body: candidate,
        })

        const saved = response?.configuration
          ? normalizeJournalConfiguration(response.configuration)
          : cloneJournalConfiguration(candidate)

        configuration.value = saved
        hasLoaded.value = true
        return {
          configuration: saved,
          persisted: response?.persisted ?? session.canPersist.value,
        }
      }

      configuration.value = cloneJournalConfiguration(candidate)
      hasLoaded.value = true
      return {
        configuration: configuration.value,
        persisted: session.canPersist.value,
      }
    } catch (err: unknown) {
      if (getHttpErrorStatus(err) === 401) {
        session.markReauthRequired()
      }
      error.value = err
      console.error('Failed to save Journal configuration:', err)
      throw err
    } finally {
      isSaving.value = false
    }
  }

  const deleteCategory = async (categoryId: string): Promise<SaveConfigurationResult> => {
    const updated = deleteTagCategoryFromConfig(configuration.value, categoryId)
    return saveConfiguration(updated)
  }

  const saveChecklist = async (
    strategyName: string,
    rules: ChecklistRule[],
    tiers: TierThreshold[]
  ): Promise<SaveConfigurationResult> => {
    const trimmedStrategy = strategyName.trim() || 'Default'
    const nextChecklists = {
      ...configuration.value.strategyChecklists,
      [trimmedStrategy]: {
        rules: rules.map(r => ({ ...r })),
        tiers: tiers.map(t => ({ ...t })),
      },
    }
    return saveConfiguration({
      ...configuration.value,
      strategyChecklists: nextChecklists,
    })
  }

  const resetConfiguration = () => {
    inFlightConfigLoad = null
    configuration.value = createEmptyJournalConfiguration()
    hasLoaded.value = false
    error.value = null
  }

  return {
    configuration,
    categories,
    panels,
    visibleTradeFormChips,
    strategyChecklists,
    checklistStrategies,
    isLoading,
    isSaving,
    hasLoaded,
    error,
    loadConfiguration,
    saveConfiguration,
    deleteCategory,
    saveChecklist,
    resetConfiguration,
  }
}
