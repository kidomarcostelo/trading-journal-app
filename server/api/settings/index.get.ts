import { defineEventHandler } from 'h3'
import { resolveSessionContext, rethrowSessionError } from '../../session/sessionContext'
import { DEFAULT_MOCK_SETTINGS } from '../../utils/mockData'
import { getSettings } from '../../utils/settings'

function withDefaultSettings(settings: Record<string, unknown>, fallbackLayout: unknown, fallbackChecklists: unknown) {
  if (!settings.chip_layout) {
    settings.chip_layout = fallbackLayout
  }
  if (!settings.strategyChecklists) {
    if (settings.checklistRules || settings.tierThresholds) {
      settings.strategyChecklists = {
        Default: {
          rules: settings.checklistRules || [],
          tiers: settings.tierThresholds || [],
        },
      }
    } else {
      settings.strategyChecklists = fallbackChecklists
    }
  }
  return settings
}

export default defineEventHandler(async (event) => {
  try {
    const ctx = await resolveSessionContext(event)

    if (ctx.mode !== 'user') {
      if (ctx.activeSpreadsheetId) {
        try {
          const client = await ctx.getGoogleSheetsClient()
          const demoSettings = await getSettings(client, ctx.activeSpreadsheetId)
          if (Object.keys(demoSettings).length > 0) {
            return withDefaultSettings(
              demoSettings,
              DEFAULT_MOCK_SETTINGS.chip_layout,
              DEFAULT_MOCK_SETTINGS.strategyChecklists
            )
          }
        } catch {
          // Fallback to mock settings below
        }
      }
      return JSON.parse(JSON.stringify(DEFAULT_MOCK_SETTINGS))
    }

    const spreadsheetId = await ctx.resolveActiveSpreadsheetId()
    if (!spreadsheetId) {
      return {
        chip_layout: { panels: [] },
        strategyChecklists: {},
      }
    }

    const client = await ctx.getGoogleSheetsClient()
    const settings = await getSettings(client, spreadsheetId)
    return withDefaultSettings(settings, { panels: [] }, {})
  } catch (error: unknown) {
    rethrowSessionError(error, 'Failed to load settings')
  }
})
