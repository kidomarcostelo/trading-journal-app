import { defineEventHandler } from 'h3'
import type { TagCategory } from '../../../types'
import {
  resolveJournalConfiguration,
  rethrowConfigurationRouteError,
} from '../../configuration/configurationContext'

export default defineEventHandler(async (event): Promise<TagCategory[]> => {
  try {
    const { store } = await resolveJournalConfiguration(event)
    const configuration = await store.load()
    return configuration.categories
  } catch (error: unknown) {
    console.error('[Config API Error]:', error)
    rethrowConfigurationRouteError(error, 'Failed to fetch config')
  }
})
