import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  createServiceAccountSheetsClient,
  deleteRow,
  getColumnLetter,
  getSheetsClient,
  loadServiceAccountCredentials,
  normalizeServiceAccountPrivateKey,
} from '../../../server/utils/googleSheets'
import { google } from 'googleapis'

// Mock useRuntimeConfig
vi.stubGlobal('useRuntimeConfig', vi.fn(() => ({
  googleServiceAccountEmail: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
  googlePrivateKey: process.env.GOOGLE_PRIVATE_KEY,
  googleSpreadsheetId: process.env.GOOGLE_SPREADSHEET_ID
})))

const { mockSheets } = vi.hoisted(() => ({
  mockSheets: {
    spreadsheets: {
      get: vi.fn(),
      batchUpdate: vi.fn(),
      values: {
        get: vi.fn(),
        append: vi.fn()
      }
    }
  }
}))

vi.mock('googleapis', () => {
  return {
    google: {
      auth: {
        GoogleAuth: vi.fn().mockImplementation(() => ({
          getClient: vi.fn().mockResolvedValue('mock-auth-client')
        }))
      },
      sheets: vi.fn().mockReturnValue(mockSheets)
    }
  }
})

describe('googleSheets utility', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = 'test@example.com'
    process.env.GOOGLE_PRIVATE_KEY = '-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQDZ\n-----END PRIVATE KEY-----'
    process.env.GOOGLE_SPREADSHEET_ID = 'sheet-id-123'
    
    // Reset useRuntimeConfig mock return value for each test
    vi.mocked(useRuntimeConfig).mockReturnValue({
      googleServiceAccountEmail: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      googlePrivateKey: process.env.GOOGLE_PRIVATE_KEY,
      googleSpreadsheetId: process.env.GOOGLE_SPREADSHEET_ID
    })
  })

  describe('getColumnLetter', () => {
    it('returns correct column letters', () => {
      expect(getColumnLetter(0)).toBe('A')
      expect(getColumnLetter(25)).toBe('Z')
      expect(getColumnLetter(26)).toBe('AA')
    })
  })

  describe('deleteRow', () => {
    it('calls batchUpdate with correct parameters', async () => {
      const mockClient = mockSheets
      mockClient.spreadsheets.get.mockResolvedValueOnce({
        data: {
          sheets: [{ properties: { title: 'Master', sheetId: 123 } }]
        }
      })

      await deleteRow(mockClient, 'sid', 5)

      expect(mockClient.spreadsheets.batchUpdate).toHaveBeenCalledWith({
        spreadsheetId: 'sid',
        requestBody: {
          requests: [
            {
              deleteDimension: {
                range: {
                  sheetId: 123,
                  dimension: 'ROWS',
                  startIndex: 4,
                  endIndex: 5
                }
              }
            }
          ]
        }
      })
    })
  })

  describe('getSheetsClient', () => {
    it('initializes GoogleAuth with correct credentials and scopes', async () => {
      // Test with standard formatted key
      const rawKey = '-----BEGIN PRIVATE KEY-----\nLINE1\n-----END PRIVATE KEY-----'
      const expectedKey = '-----BEGIN PRIVATE KEY-----\nLINE1\n-----END PRIVATE KEY-----'
      
      vi.mocked(useRuntimeConfig).mockReturnValue({
        googleServiceAccountEmail: 'test@example.com',
        googlePrivateKey: rawKey,
        googleSpreadsheetId: 'sheet-id-123'
      })

      await getSheetsClient()
      
      expect(google.auth.GoogleAuth).toHaveBeenCalledWith({
        credentials: {
          client_email: 'test@example.com',
          private_key: expectedKey,
        },
        scopes: ['https://www.googleapis.com/auth/spreadsheets'],
      })
    })
  })

  it('returns a sheets client', async () => {
    const client = await getSheetsClient()
    expect(client).toBeDefined()
    expect(google.sheets).toHaveBeenCalledWith({ version: 'v4', auth: 'mock-auth-client' })
  })

  it('throws and logs an error if credentials are missing', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    
    vi.mocked(useRuntimeConfig).mockReturnValue({
      googleServiceAccountEmail: '',
      googlePrivateKey: '',
      googleSpreadsheetId: 'sheet-id-123'
    })

    await expect(getSheetsClient()).rejects.toThrow('Google Service Account credentials are missing')
    expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('Google Service Account credentials are missing'))
    
    consoleSpy.mockRestore()
  })

  it('Nuclear Option: fixes keys with mixed newlines, spaces, and literal \n', async () => {
    // This simulates the messy inputs we've seen
    const rawKey = ` -----BEGIN PRIVATE KEY----- LINE1 \n LINE2 
    LINE3 -----END PRIVATE KEY----- `
    const expectedKey = '-----BEGIN PRIVATE KEY-----\nLINE1LINE2LINE3\n-----END PRIVATE KEY-----'
    
    vi.mocked(useRuntimeConfig).mockReturnValue({
      googleServiceAccountEmail: 'test@example.com',
      googlePrivateKey: rawKey,
      googleSpreadsheetId: 'sheet-id-123'
    })

    await getSheetsClient()
    
    expect(google.auth.GoogleAuth).toHaveBeenCalledWith({
      credentials: {
        client_email: 'test@example.com',
        private_key: expectedKey,
      },
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    })
  })

  it('handles Base64 encoded keys (safe for CI/CD)', async () => {
    const rawKey = '-----BEGIN PRIVATE KEY-----\nLINE1\n-----END PRIVATE KEY-----'
    const base64Key = Buffer.from(rawKey).toString('base64')
    
    vi.mocked(useRuntimeConfig).mockReturnValue({
      googleServiceAccountEmail: 'test@example.com',
      googlePrivateKey: base64Key,
      googleSpreadsheetId: 'sheet-id-123'
    })

    await getSheetsClient()
    
    expect(google.auth.GoogleAuth).toHaveBeenCalledWith({
      credentials: {
        client_email: 'test@example.com',
        private_key: rawKey, // Should be decoded back to original
      },
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    })
  })

  describe('shared service account credential loader', () => {
    it('normalizes quoted keys cleanly', () => {
      const quoted = '"-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----"'
      expect(normalizeServiceAccountPrivateKey(quoted)).toBe(
        '-----BEGIN PRIVATE KEY-----\nABC\n-----END PRIVATE KEY-----'
      )
    })

    it('loads credentials from standard and NUXT_ prefixed env keys', () => {
      const creds = loadServiceAccountCredentials({
        env: {
          NUXT_GOOGLE_SERVICE_ACCOUNT_EMAIL: 'cli@project.iam.gserviceaccount.com',
          NUXT_GOOGLE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nXYZ\\n-----END PRIVATE KEY-----',
        },
      })

      expect(creds).toEqual({
        clientEmail: 'cli@project.iam.gserviceaccount.com',
        privateKey: '-----BEGIN PRIVATE KEY-----\nXYZ\n-----END PRIVATE KEY-----',
      })
    })

    it('returns null when service account credentials are incomplete', () => {
      expect(loadServiceAccountCredentials({ env: { GOOGLE_SERVICE_ACCOUNT_EMAIL: 'only@email.com' } })).toBeNull()
    })

    it('creates a sheets v4 client from normalized credentials', async () => {
      const client = await createServiceAccountSheetsClient({
        clientEmail: 'sa@example.com',
        privateKey: '-----BEGIN PRIVATE KEY-----\nKEY\n-----END PRIVATE KEY-----',
      })

      expect(client).toBeDefined()
      expect(google.auth.GoogleAuth).toHaveBeenCalledWith({
        credentials: {
          client_email: 'sa@example.com',
          private_key: '-----BEGIN PRIVATE KEY-----\nKEY\n-----END PRIVATE KEY-----',
        },
        scopes: ['https://www.googleapis.com/auth/spreadsheets'],
      })
    })
  })
})