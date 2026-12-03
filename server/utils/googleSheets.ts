import { google } from 'googleapis'
import type { SheetsClient } from '../repositories/googleSheetsTradeAdapter'

export const GOOGLE_SHEETS_SCOPES = ['https://www.googleapis.com/auth/spreadsheets'] as const

export interface ServiceAccountCredentials {
  clientEmail: string
  privateKey: string
}

export interface ServiceAccountCredentialSource {
  email?: string
  privateKey?: string
  env?: Record<string, string | undefined>
}

/**
 * Normalize raw Service Account PEM private keys across quoted strings,
 * Base64-encoded secrets, literal `\n` escapes, and broken whitespace.
 */
export function normalizeServiceAccountPrivateKey(rawPrivateKey: string): string {
  let privateKey = rawPrivateKey.trim()

  if (
    (privateKey.startsWith('"') && privateKey.endsWith('"')) ||
    (privateKey.startsWith("'") && privateKey.endsWith("'"))
  ) {
    privateKey = privateKey.slice(1, -1)
  }

  if (!privateKey.startsWith('-----')) {
    try {
      const decoded = Buffer.from(privateKey, 'base64').toString('utf-8')
      if (decoded.includes('-----BEGIN PRIVATE KEY-----')) {
        privateKey = decoded
      }
    } catch {
      // Ignore malformed base64 and fall through to PEM normalization
    }
  }

  const header = '-----BEGIN PRIVATE KEY-----'
  const footer = '-----END PRIVATE KEY-----'

  if (privateKey.includes(header) && privateKey.includes(footer)) {
    const startIdx = privateKey.indexOf(header) + header.length
    const endIdx = privateKey.indexOf(footer)
    const body = privateKey
      .substring(startIdx, endIdx)
      .replace(/\\n/g, '')
      .replace(/\s/g, '')
    privateKey = `${header}\n${body}\n${footer}`
  }

  return privateKey
}

/**
 * Resolve Service Account credentials from explicit values or standard / NUXT_ env vars.
 */
export function loadServiceAccountCredentials(
  source: ServiceAccountCredentialSource = {}
): ServiceAccountCredentials | null {
  const env = source.env ?? process.env
  const clientEmail = (
    source.email ??
    env.GOOGLE_SERVICE_ACCOUNT_EMAIL ??
    env.NUXT_GOOGLE_SERVICE_ACCOUNT_EMAIL ??
    ''
  ).trim()
  const rawPrivateKey =
    source.privateKey ??
    env.GOOGLE_PRIVATE_KEY ??
    env.NUXT_GOOGLE_PRIVATE_KEY ??
    ''

  if (!clientEmail || !rawPrivateKey.trim()) {
    return null
  }

  return {
    clientEmail,
    privateKey: normalizeServiceAccountPrivateKey(rawPrivateKey),
  }
}

/**
 * Instantiate an authenticated Google Sheets v4 client from Service Account credentials.
 */
export async function createServiceAccountSheetsClient(
  credentials: ServiceAccountCredentials
): Promise<SheetsClient> {
  const auth = new google.auth.GoogleAuth({
    credentials: {
      client_email: credentials.clientEmail,
      private_key: credentials.privateKey,
    },
    scopes: [...GOOGLE_SHEETS_SCOPES],
  })

  const authClient = await auth.getClient()
  return google.sheets({
    version: 'v4',
    auth: authClient as Parameters<typeof google.sheets>[0]['auth'],
  }) as unknown as SheetsClient
}

export const getSheetsClient = async (): Promise<SheetsClient> => {
  const config = useRuntimeConfig()
  const credentials = loadServiceAccountCredentials({
    email: config.googleServiceAccountEmail,
    privateKey: config.googlePrivateKey,
    env: {},
  })

  if (!credentials) {
    const errorMsg = 'Google Service Account credentials are missing. Check GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_PRIVATE_KEY environment variables.'
    console.error(`[GoogleSheets] ${errorMsg}`)
    throw new Error(errorMsg)
  }

  return createServiceAccountSheetsClient(credentials)
}

export function getColumnLetter(index: number): string {
  let letter = '';
  while (index >= 0) {
    letter = String.fromCharCode((index % 26) + 65) + letter;
    index = Math.floor(index / 26) - 1;
  }
  return letter;
}

export async function deleteRow(
  client: {
    spreadsheets: {
      get(params: { spreadsheetId: string }): Promise<{
        data: { sheets?: Array<{ properties?: { title?: string | null; sheetId?: number | null } | null }> | null }
      }>
      batchUpdate(params: {
        spreadsheetId: string
        requestBody: {
          requests: Array<{
            deleteDimension: {
              range: { sheetId: number | null | undefined; dimension: string; startIndex: number; endIndex: number }
            }
          }>
        }
      }): Promise<unknown>
    }
  },
  spreadsheetId: string,
  rowIndex: number
) {
  // To use deleteDimension, we need the sheetId (the internal numeric ID, not the spreadsheetId)
  // We can fetch it by name 'Master'
  const sheetInfo = await client.spreadsheets.get({
    spreadsheetId,
  })

  const sheet = sheetInfo.data.sheets?.find(s => s.properties?.title === 'Master')
  if (!sheet) {
    throw new Error("Sheet 'Master' not found.")
  }

  const sheetId = sheet.properties?.sheetId

  await client.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        {
          deleteDimension: {
            range: {
              sheetId,
              dimension: 'ROWS',
              startIndex: rowIndex - 1, // 0-based for API
              endIndex: rowIndex
            }
          }
        }
      ]
    }
  })
}