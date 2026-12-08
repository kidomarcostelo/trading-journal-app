import { defineEventHandler } from 'h3'
import type { JournalConfiguration } from '../../../types'
import {
  resolveJournalConfiguration,
  rethrowConfigurationRouteError,
} from '../../configuration/configurationContext'

export default defineEventHandler(async (event): Promise<JournalConfiguration> => {
  try {
    const { store } = await resolveJournalConfiguration(event)
    return await store.load()
  } catch (error: unknown) {
    console.error('[Configuration GET API Error]:', error)
    rethrowConfigurationRouteError(error, 'Failed to load Journal configuration')
  }
})
