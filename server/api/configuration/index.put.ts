import { createError, defineEventHandler, readBody } from 'h3'
import type { JournalConfiguration } from '../../../types'
import {
  resolveJournalConfiguration,
  rethrowConfigurationRouteError,
} from '../../configuration/configurationContext'
import type { RawJournalConfiguration } from '../../../utils/journalConfiguration'

type PutConfigurationBody = RawJournalConfiguration & {
  deleteCategoryId?: unknown
}

export default defineEventHandler(async (event): Promise<{
  success: boolean
  persisted: boolean
  configuration: JournalConfiguration
}> => {
  try {
    const body = await readBody<PutConfigurationBody>(event)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Request body must be a configuration object.',
      })
    }

    const { store, canPersist } = await resolveJournalConfiguration(event, {
      requireWritableSpreadsheet: true,
    })

    if (typeof body.deleteCategoryId === 'string' && body.deleteCategoryId.trim()) {
      const configuration = await store.deleteCategory(body.deleteCategoryId)
      return { success: true, persisted: canPersist, configuration }
    }

    const hasFullSections =
      body.categories !== undefined &&
      body.panels !== undefined &&
      body.visibleTradeFormChips !== undefined &&
      body.strategyChecklists !== undefined

    const configuration = hasFullSections
      ? await store.save(body)
      : await store.update(body as Partial<JournalConfiguration>)

    return {
      success: true,
      persisted: canPersist,
      configuration,
    }
  } catch (error: unknown) {
    console.error('[Configuration PUT API Error]:', error)
    rethrowConfigurationRouteError(error, 'Failed to update Journal configuration')
  }
})
