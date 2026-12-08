import { createError, defineEventHandler, readBody } from 'h3'
import type { TagCategory } from '../../../types'
import {
  resolveJournalConfiguration,
  rethrowConfigurationRouteError,
} from '../../configuration/configurationContext'

export default defineEventHandler(async (event) => {
  try {
    const body = await readBody<TagCategory[]>(event)
    if (!Array.isArray(body)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Body must be an array of TagCategory',
      })
    }

    const { store } = await resolveJournalConfiguration(event, {
      requireWritableSpreadsheet: true,
    })
    await store.update({ categories: body })

    return { success: true }
  } catch (error: unknown) {
    console.error('[Config PUT API Error]:', error)
    rethrowConfigurationRouteError(error, 'Failed to update chip library')
  }
})
