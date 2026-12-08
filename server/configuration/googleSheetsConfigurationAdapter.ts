import type { JournalConfiguration } from '~/types'
import type { SheetsClient } from '../repositories/googleSheetsTradeAdapter'
import { ensureSheetExists, isMissingSheetRangeError } from '../utils/googleSheets'
import { getSettings, saveSettings } from '../utils/settings'
import {
  cloneJournalConfiguration,
  normalizeJournalConfiguration,
  parseChipsColumns,
  serializeChipsColumns,
  type JournalConfigurationStorageAdapter,
  type RawJournalConfiguration,
} from '../../utils/journalConfiguration'

export const CHIPS_SHEET_NAME = 'Chips'

/**
 * Google Sheets storage adapter backing the Journal Configuration module across
 * the `Chips` tab (`TagCategory[]` columns) and `Settings` tab (`chip_layout` & `strategyChecklists`).
 */
export class GoogleSheetsConfigurationAdapter implements JournalConfigurationStorageAdapter {
  private readonly client: SheetsClient
  private readonly spreadsheetId: string

  constructor(options: { client: SheetsClient; spreadsheetId: string }) {
    this.client = options.client
    this.spreadsheetId = options.spreadsheetId
  }

  private async readChipsColumns(): Promise<unknown[][] | null> {
    if (typeof this.client.spreadsheets?.values?.get !== 'function') {
      return null
    }
    try {
      const response = await this.client.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetId,
        range: `${CHIPS_SHEET_NAME}!A:ZZ`,
        majorDimension: 'COLUMNS',
      })
      return response.data.values ?? []
    } catch (error: unknown) {
      if (isMissingSheetRangeError(error)) {
        return []
      }
      throw error
    }
  }

  async read(): Promise<RawJournalConfiguration | null> {
    if (typeof this.client?.spreadsheets?.values?.get !== 'function') {
      return null
    }

    const [chipColumns, rawSettings] = await Promise.all([
      this.readChipsColumns(),
      getSettings(this.client, this.spreadsheetId),
    ])

    const categories = parseChipsColumns(chipColumns)
    const hasSettings = rawSettings && Object.keys(rawSettings).length > 0

    if (categories.length === 0 && !hasSettings) {
      return null
    }

    return {
      ...(rawSettings || {}),
      categories,
    }
  }

  async write(config: JournalConfiguration): Promise<JournalConfiguration> {
    const normalized = normalizeJournalConfiguration(config)
    await ensureSheetExists(this.client, this.spreadsheetId, CHIPS_SHEET_NAME)

    const columns = serializeChipsColumns(normalized.categories)
    if (typeof this.client.spreadsheets?.values?.clear === 'function') {
      await this.client.spreadsheets.values.clear({
        spreadsheetId: this.spreadsheetId,
        range: `${CHIPS_SHEET_NAME}!A:ZZ`,
      })
    }

    if (columns.length > 0 && typeof this.client.spreadsheets?.values?.update === 'function') {
      await this.client.spreadsheets.values.update({
        spreadsheetId: this.spreadsheetId,
        range: `${CHIPS_SHEET_NAME}!A1`,
        valueInputOption: 'USER_ENTERED',
        requestBody: {
          majorDimension: 'COLUMNS',
          values: columns,
        },
      })
    }

    await saveSettings(this.client, this.spreadsheetId, 'chip_layout', {
      panels: normalized.panels,
      visibleTradeFormChips: normalized.visibleTradeFormChips,
    })

    await saveSettings(this.client, this.spreadsheetId, 'strategyChecklists', normalized.strategyChecklists)

    return cloneJournalConfiguration(normalized)
  }
}
