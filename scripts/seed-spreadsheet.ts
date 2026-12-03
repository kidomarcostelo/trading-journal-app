import { execSync } from 'child_process'
import dotenv from 'dotenv'
import { google } from 'googleapis'
import type { SheetsClient } from '../server/repositories/googleSheetsTradeAdapter'
import {
  createServiceAccountSheetsClient,
  loadServiceAccountCredentials,
} from '../server/utils/googleSheets'
import { seedSpreadsheet } from '../server/utils/seeder'

dotenv.config()

async function resolveCliSheetsClient(): Promise<SheetsClient | null> {
  const credentials = loadServiceAccountCredentials()
  if (credentials) {
    return createServiceAccountSheetsClient(credentials)
  }

  let accessToken = process.env.ACCESS_TOKEN
  if (!accessToken) {
    try {
      accessToken = execSync('gcloud auth print-access-token', { encoding: 'utf-8' }).trim()
    } catch {
      // Ignore gcloud CLI unavailability and let caller report missing credentials
    }
  }

  if (!accessToken) {
    return null
  }

  const oauth2Client = new google.auth.OAuth2()
  oauth2Client.setCredentials({ access_token: accessToken })
  return google.sheets({ version: 'v4', auth: oauth2Client }) as unknown as SheetsClient
}

async function seed() {
  const spreadsheetId =
    process.env.DEMO_SPREADSHEET_ID ||
    process.env.GOOGLE_SPREADSHEET_ID ||
    process.env.NUXT_GOOGLE_SPREADSHEET_ID ||
    '1jK13-Hx5HtvrFue9eg4SbB8JWrnAznua6xkNB2pinEw'

  const client = await resolveCliSheetsClient()
  if (!client) {
    console.error('Missing credentials. Please configure GOOGLE_SERVICE_ACCOUNT_EMAIL + GOOGLE_PRIVATE_KEY or login via gcloud.')
    process.exit(1)
  }

  console.log('Seeding trading journal spreadsheet...')

  const ok = await seedSpreadsheet(client, spreadsheetId)
  if (!ok) {
    process.exit(1)
  }
  console.log('✅ Successfully seeded the entire spreadsheet with full dummy data, chips, and settings!')
}

seed()
