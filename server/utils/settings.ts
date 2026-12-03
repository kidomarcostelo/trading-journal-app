import type { SheetsClient } from '../repositories/googleSheetsTradeAdapter'

export const SETTINGS_SHEET_NAME = 'Settings'

type SettingsSheetsClient = SheetsClient & {
  spreadsheets: {
    batchUpdate(params: {
      spreadsheetId: string
      requestBody: {
        requests: Array<unknown>
      }
    }): Promise<unknown>
  }
}

async function ensureSettingsSheetExists(client: SheetsClient, spreadsheetId: string) {
  try {
    const spreadsheet = await client.spreadsheets.get({ spreadsheetId })
    const sheetExists = spreadsheet.data.sheets?.some(
      s => s.properties?.title === SETTINGS_SHEET_NAME
    )

    if (!sheetExists) {
      console.log(`[Settings] Creating missing sheet: ${SETTINGS_SHEET_NAME}`)
      await (client as SettingsSheetsClient).spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
          requests: [
            {
              addSheet: {
                properties: {
                  title: SETTINGS_SHEET_NAME,
                },
              },
            },
          ],
        },
      })

      await client.spreadsheets.values.update({
        spreadsheetId,
        range: `${SETTINGS_SHEET_NAME}!A1:B1`,
        valueInputOption: 'USER_ENTERED',
        requestBody: {
          values: [['Key', 'Value']],
        },
      })
    }
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Unknown error'
    console.error('[Settings] Error ensuring sheet exists:', msg)
  }
}

function isMissingSettingsRange(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const record = error as { message?: unknown; code?: unknown; status?: unknown; statusCode?: unknown }
  const code = record.code ?? record.status ?? record.statusCode
  const msg = typeof record.message === 'string' ? record.message : ''
  return code === 400 || msg.includes('Unable to parse range')
}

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
    if (isMissingSettingsRange(error)) {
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
  await ensureSettingsSheetExists(client, spreadsheetId)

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
