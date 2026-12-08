import { defineEventHandler } from 'h3'
import {
  resolveJournalConfiguration,
  rethrowConfigurationRouteError,
} from '../../configuration/configurationContext'

export default defineEventHandler(async (event) => {
  try {
    const { store } = await resolveJournalConfiguration(event)
    const config = await store.load()
    return {
      chip_layout: {
        panels: config.panels,
        visibleTradeFormChips: config.visibleTradeFormChips,
      },
      strategyChecklists: config.strategyChecklists,
    }
  } catch (error: unknown) {
    rethrowConfigurationRouteError(error, 'Failed to load settings')
  }
})
