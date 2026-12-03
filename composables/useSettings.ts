import type { ChecklistRule, TierThreshold, StrategyChecklistConfig } from '../types'
import { useSafeState } from '../utils/nuxtState'

const DEFAULT_TRADE_FORM_CHIPS = ['Strategies', 'Price Action']

export const useSettings = () => {
  const settings = useSafeState('settings-layout', () => ({
    panels: [] as { id: string, title: string, categories: string[] }[],
    visibleTradeFormChips: [...DEFAULT_TRADE_FORM_CHIPS] as string[]
  }))
  
  const strategyChecklists = useSafeState<StrategyChecklistConfig>('settings-strategy-checklists', () => ({}))
  
  const isLoading = useSafeState('settings-loading', () => false)
  const error = useSafeState<unknown>('settings-error', () => null)

  const fetchSettings = async () => {
    isLoading.value = true
    error.value = null
    try {
      const data = await $fetch<any>('/api/settings')
      if (data) {
        // Migration logic for old chip_layout or if data is the old layout itself
        const layoutData = data.chip_layout || data
        const defaultChips = ['Strategies', 'Price Action']
        
        if (layoutData.strategy || layoutData.psychology) {
          const migratedPanels = []
          if (layoutData.strategy) migratedPanels.push({ id: 'strategy-' + Date.now(), title: 'Strategy & Tags', categories: layoutData.strategy })
          if (layoutData.psychology) migratedPanels.push({ id: 'psychology-' + Date.now(), title: 'Psychology', categories: layoutData.psychology })
          settings.value = { panels: migratedPanels, visibleTradeFormChips: layoutData.visibleTradeFormChips || defaultChips }
        } else {
          const normalizedPanels = Array.isArray(layoutData.panels)
            ? layoutData.panels.map((panel: { id: string; title: string; categories?: unknown; chip_ids?: unknown }) => ({
                id: panel.id,
                title: panel.title,
                categories: Array.isArray(panel.categories)
                  ? panel.categories
                  : Array.isArray(panel.chip_ids)
                    ? panel.chip_ids
                    : [],
              }))
            : []
          settings.value = {
            panels: normalizedPanels,
            visibleTradeFormChips: layoutData.visibleTradeFormChips || defaultChips,
          }
        }
        
        if (data.strategyChecklists) {
          strategyChecklists.value = data.strategyChecklists
        } else if (data.checklistRules || data.tierThresholds) {
          strategyChecklists.value = {
            'Default': {
              rules: data.checklistRules || [],
              tiers: data.tierThresholds || []
            }
          }
        }
      }
    } catch (e) {
      error.value = e
      console.error('Failed to fetch settings:', e)
    } finally {
      isLoading.value = false
    }
  }

  const saveSettings = async () => {
    isLoading.value = true
    error.value = null
    try {
      // Save specifically as chip_layout using the new key/value format
      await $fetch('/api/settings', {
        method: 'POST',
        body: { key: 'chip_layout', value: settings.value }
      })
    } catch (e) {
      error.value = e
      console.error('Failed to save settings:', e)
      throw e
    } finally {
      isLoading.value = false
    }
  }

  const saveChecklistConfig = async (strategyName: string, rules: ChecklistRule[], tiers: TierThreshold[]) => {
    isLoading.value = true
    error.value = null
    try {
      const updatedConfig = { ...strategyChecklists.value }
      updatedConfig[strategyName] = { rules, tiers }
      
      await $fetch('/api/settings', { method: 'POST', body: { key: 'strategyChecklists', value: updatedConfig } })
      
      strategyChecklists.value = updatedConfig
    } catch (e) {
      error.value = e
      console.error('Failed to save checklist config:', e)
      throw e
    } finally {
      isLoading.value = false
    }
  }

  const updateLayout = (newLayout: { strategy: string[], psychology: string[] } | { panels: any[] }) => {
    settings.value = newLayout as any
  }

  const resetSettings = () => {
    settings.value = {
      panels: [],
      visibleTradeFormChips: [...DEFAULT_TRADE_FORM_CHIPS],
    }
    strategyChecklists.value = {}
    error.value = null
  }

  return {
    settings,
    strategyChecklists,
    isLoading,
    error,
    fetchSettings,
    saveSettings,
    saveChecklistConfig,
    updateLayout,
    resetSettings
  }
}
