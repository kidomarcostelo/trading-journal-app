import { describe, it, expect, vi, beforeEach } from 'vitest'
import handler from '../../../../server/api/trades/seed.post'
import * as sessionContextMod from '../../../../server/session/sessionContext'
import * as seederMod from '../../../../server/utils/seeder'

vi.mock('h3', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    defineEventHandler: (fn: any) => fn,
  }
})

vi.mock('../../../../server/session/sessionContext', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    resolveSessionContext: vi.fn(),
  }
})

vi.mock('../../../../server/utils/seeder', () => ({
  seedSpreadsheet: vi.fn().mockResolvedValue(true),
}))

describe('POST /api/trades/seed', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('blocks seeding in guest or demo mode with 403', async () => {
    vi.mocked(sessionContextMod.resolveSessionContext).mockResolvedValue({
      mode: 'guest',
      user: { email: 'guest@portfolio.demo', isGuest: true },
      activeSpreadsheetId: 'demo-sheet-1',
      canPersist: false,
      canUploadMedia: false,
      needsReauth: false,
      toClientContext: vi.fn(),
      getGoogleAuthClient: vi.fn(),
      getGoogleSheetsClient: vi.fn(),
      getJournalManifestStore: vi.fn(),
      resolveActiveSpreadsheetId: async () => 'demo-sheet-1',
      setActiveSpreadsheetId: vi.fn(),
    })

    await expect(handler({} as any)).rejects.toMatchObject({ statusCode: 403 })
    expect(seederMod.seedSpreadsheet).not.toHaveBeenCalled()
  })

  it('seeds the user active Journal using the user OAuth Sheets client', async () => {
    const fakeClient = { kind: 'user-oauth-sheets' }
    vi.mocked(sessionContextMod.resolveSessionContext).mockResolvedValue({
      mode: 'user',
      user: { email: 'trader@gmail.com', isGuest: false },
      activeSpreadsheetId: 'user-sheet-1',
      canPersist: true,
      canUploadMedia: true,
      needsReauth: false,
      toClientContext: vi.fn(),
      getGoogleAuthClient: vi.fn(),
      getGoogleSheetsClient: async () => fakeClient as any,
      getJournalManifestStore: vi.fn(),
      resolveActiveSpreadsheetId: async () => 'user-sheet-1',
      setActiveSpreadsheetId: vi.fn(),
    })

    const res = await handler({} as any)
    expect(seederMod.seedSpreadsheet).toHaveBeenCalledWith(fakeClient, 'user-sheet-1')
    expect(res).toEqual({ success: true, spreadsheetId: 'user-sheet-1' })
  })
})
