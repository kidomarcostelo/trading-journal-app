import { defineEventHandler } from 'h3'
import { resolveSessionContext, rethrowSessionError } from '../../session/sessionContext'
import { DEFAULT_MOCK_CHIPS } from '../../utils/mockData'
import type { ChipCategory } from '../../../types'

function parseChipsColumns(columns: unknown[][] | null | undefined): ChipCategory[] {
  if (!columns || columns.length === 0) return []
  return columns
    .map(col => ({
      id: String(col[0] ?? '').trim(),
      values: col.slice(1).map(v => String(v ?? '')).filter(v => v !== ''),
    }))
    .filter(cat => cat.id.length > 0)
}

export default defineEventHandler(async (event): Promise<ChipCategory[]> => {
  try {
    const ctx = await resolveSessionContext(event)

    if (ctx.mode !== 'user') {
      if (ctx.activeSpreadsheetId) {
        try {
          const client = await ctx.getGoogleSheetsClient()
          const response = await client.spreadsheets.values.get({
            spreadsheetId: ctx.activeSpreadsheetId,
            range: 'Chips!A:ZZ',
            majorDimension: 'COLUMNS',
          })
          const parsed = parseChipsColumns(response.data.values)
          if (parsed.length > 0) {
            return parsed
          }
        } catch (e: unknown) {
          console.warn('Failed to fetch chips from demo spreadsheet, fallback to default chips:', e)
        }
      }
      return DEFAULT_MOCK_CHIPS
    }

    const spreadsheetId = await ctx.resolveActiveSpreadsheetId()
    if (!spreadsheetId) {
      return []
    }

    const client = await ctx.getGoogleSheetsClient()
    const response = await client.spreadsheets.values.get({
      spreadsheetId,
      range: 'Chips!A:ZZ',
      majorDimension: 'COLUMNS',
    })

    return parseChipsColumns(response.data.values)
  } catch (error: unknown) {
    console.error('[Config API Error]:', error)
    rethrowSessionError(error, 'Failed to fetch config')
  }
})
