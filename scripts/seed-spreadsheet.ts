import { google } from 'googleapis'
import dotenv from 'dotenv'
import { seedSpreadsheet } from '../server/utils/seeder'

import { execSync } from 'child_process'

dotenv.config()

async function seed() {
  const serviceAccountEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || process.env.NUXT_GOOGLE_SERVICE_ACCOUNT_EMAIL
  let privateKey = process.env.GOOGLE_PRIVATE_KEY || process.env.NUXT_GOOGLE_PRIVATE_KEY
  let accessToken = process.env.ACCESS_TOKEN
  const spreadsheetId = process.env.DEMO_SPREADSHEET_ID || process.env.GOOGLE_SPREADSHEET_ID || process.env.NUXT_GOOGLE_SPREADSHEET_ID || '1jK13-Hx5HtvrFue9eg4SbB8JWrnAznua6xkNB2pinEw'

  let client: any

  if (serviceAccountEmail && privateKey) {
    privateKey = privateKey.trim()
    if (privateKey.startsWith('"') && privateKey.endsWith('"')) {
      privateKey = privateKey.slice(1, -1)
    }
    if (!privateKey.startsWith('-----')) {
      try {
        const decoded = Buffer.from(privateKey, 'base64').toString('utf-8')
        if (decoded.includes('-----BEGIN PRIVATE KEY-----')) {
          privateKey = decoded
        }
      } catch (e) {
        // Ignore
      }
    }
    const header = '-----BEGIN PRIVATE KEY-----'
    const footer = '-----END PRIVATE KEY-----'
    if (privateKey.includes(header) && privateKey.includes(footer)) {
      const startIdx = privateKey.indexOf(header) + header.length
      const endIdx = privateKey.indexOf(footer)
      let body = privateKey.substring(startIdx, endIdx)
      body = body.replace(/\\n/g, '')
      body = body.replace(/\s/g, '')
      privateKey = `${header}\n${body}\n${footer}`
    }

    const auth = new google.auth.GoogleAuth({
      credentials: {
        client_email: serviceAccountEmail,
        private_key: privateKey,
      },
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    })
    client = google.sheets({ version: 'v4', auth: await auth.getClient() as any })
  } else {
    if (!accessToken) {
      try {
        accessToken = execSync('gcloud auth print-access-token', { encoding: 'utf-8' }).trim()
      } catch (e) {
        // Ignore
      }
    }

    if (accessToken) {
      const oauth2Client = new google.auth.OAuth2()
      oauth2Client.setCredentials({ access_token: accessToken })
      client = google.sheets({ version: 'v4', auth: oauth2Client })
    } else {
      console.error('Missing credentials. Please configure GOOGLE_SERVICE_ACCOUNT_EMAIL + GOOGLE_PRIVATE_KEY or login via gcloud.')
      process.exit(1)
    }
  }

  console.log('Seeding trading journal spreadsheet...')

  const ok = await seedSpreadsheet(client, spreadsheetId)
  if (!ok) {
    process.exit(1)
  }
  console.log('✅ Successfully seeded the entire spreadsheet with full dummy data, chips, and settings!')
}

seed()
