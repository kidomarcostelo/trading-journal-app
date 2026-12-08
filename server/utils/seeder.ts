import {
  type BootstrapperSheetsClient,
  defaultSpreadsheetBootstrapper,
} from '../bootstrap/spreadsheetBootstrapper'

/**
 * Populate a demo or CLI spreadsheet with canonical headers, default config tabs, and sample trades.
 */
export async function seedSpreadsheet(client: BootstrapperSheetsClient, spreadsheetId: string): Promise<boolean> {
  try {
    await defaultSpreadsheetBootstrapper.seedDemoData(client, spreadsheetId)
    console.log(`[Seeder] Successfully seeded spreadsheet: ${spreadsheetId}`)
    return true
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    console.error(`[Seeder] Error seeding spreadsheet ${spreadsheetId}:`, message)
    return false
  }
}
