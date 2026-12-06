import { createError, defineEventHandler, readBody } from 'h3'
import type { StrategyChecklistConfig } from '../../../types'
import {
  resolveJournalConfiguration,
  rethrowConfigurationRouteError,
} from '../../configuration/configurationContext'
import { normalizeJournalConfiguration } from '../../../utils/journalConfiguration'

export default defineEventHandler(async (event) => {
  try {
    const body = await readBody<{ key?: string; value?: unknown } & Record<string, unknown>>(event)

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Invalid body',
      })
    }

    const { store } = await resolveJournalConfiguration(event, {
      requireWritableSpreadsheet: true,
    })

    if (body.key === 'strategyChecklists' && body.value !== undefined) {
      await store.update({ strategyChecklists: body.value as StrategyChecklistConfig })
      return { success: true }
    }

    const layoutPayload = body.key === 'chip_layout' && body.value !== undefined ? body.value : body
    const normalized = normalizeJournalConfiguration({ chip_layout: layoutPayload })
    await store.update({
      panels: normalized.panels,
      visibleTradeFormChips: normalized.visibleTradeFormChips,
    })

    return { success: true }
  } catch (error: unknown) {
    rethrowConfigurationRouteError(error, 'Failed to save settings')
  }
})
