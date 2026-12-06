import type { SheetsClient } from '../repositories/googleSheetsTradeAdapter'
import { ensureSheetExists, isMissingSheetRangeError } from './googleSheets'

export const SETTINGS_SHEET_NAME = 'Settings'

export async function getSettings(
  client: SheetsClient,
  spreadsheetId: string
): Promise<Record<string, unknown>> {
  try {
    const response = await client.spreadsheets.values.get({
      spreadsheetId,
      range: `${SETTINGS_SHEET_NAME}!A:B`,
    })

    const rows = response.data.values
    if (!rows || rows.length <= 1) {
      return {}
    }

    const settings: Record<string, unknown> = {}
    for (let i = 1; i < rows.length; i++) {
      const [rawKey, rawValue] = rows[i]
      const key = typeof rawKey === 'string' ? rawKey : String(rawKey ?? '')
      if (!key) continue
      const valStr = typeof rawValue === 'string' ? rawValue : String(rawValue ?? '')
      try {
        settings[key] = JSON.parse(valStr)
      } catch {
        settings[key] = rawValue
      }
    }
    return settings
  } catch (error: unknown) {
    if (isMissingSheetRangeError(error)) {
      console.warn(`[Settings] Sheet '${SETTINGS_SHEET_NAME}' not found. Returning empty settings.`)
      return {}
    }
    throw error
  }
}

export async function saveSettings(
  client: SheetsClient,
  spreadsheetId: string,
  key: string,
  value: unknown
): Promise<void> {
  await ensureSheetExists(client, spreadsheetId, SETTINGS_SHEET_NAME, ['Key', 'Value'])

  const response = await client.spreadsheets.values.get({
    spreadsheetId,
    range: `${SETTINGS_SHEET_NAME}!A:B`,
  })

  const rows = response.data.values || []
  let rowIndex = -1
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0] ?? '') === key) {
      rowIndex = i + 1
      break
    }
  }

  const valueString = JSON.stringify(value)

  if (rowIndex !== -1) {
    await client.spreadsheets.values.update({
      spreadsheetId,
      range: `${SETTINGS_SHEET_NAME}!B${rowIndex}`,
      valueInputOption: 'USER_ENTERED',
      requestBody: {
        values: [[valueString]],
      },
    })
  } else {
    await client.spreadsheets.values.append({
      spreadsheetId,
      range: `${SETTINGS_SHEET_NAME}!A:B`,
      valueInputOption: 'USER_ENTERED',
      requestBody: {
        values: [[key, valueString]],
      },
    })
  }
}
