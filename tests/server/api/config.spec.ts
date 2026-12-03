import { describe, it, expect, vi, beforeEach } from 'vitest'
import getHandler from '../../../server/api/config/index.get'
import putHandler from '../../../server/api/config/index.put'
import * as sessionContextMod from '../../../server/session/sessionContext'
import { DEFAULT_MOCK_CHIPS } from '../../../server/utils/mockData'
import { readBody } from 'h3'

vi.mock('h3', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    defineEventHandler: (fn: any) => fn,
    readBody: vi.fn(),
  }
})

vi.mock('../../../server/session/sessionContext', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    resolveSessionContext: vi.fn(),
  }
})

describe('Config API (/api/config)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('fetches and parses chips using the user OAuth Sheets client and activeSpreadsheetId', async () => {
    const mockGet = vi.fn().mockResolvedValue({
      data: {
        values: [
          ['Strategies', 'Breakout', 'Pullback'],
          ['Emotions', 'Disciplined', 'FOMO'],
        ],
      },
    })

    vi.mocked(sessionContextMod.resolveSessionContext).mockResolvedValue({
      mode: 'user',
      user: { email: 'trader@gmail.com', isGuest: false },
      activeSpreadsheetId: 'user-sheet-1',
      canPersist: true,
      canUploadMedia: true,
      needsReauth: false,
      toClientContext: vi.fn(),
      getGoogleAuthClient: vi.fn(),
      getGoogleSheetsClient: async () => ({ spreadsheets: { values: { get: mockGet } } }) as any,
      getJournalManifestStore: vi.fn(),
      resolveActiveSpreadsheetId: async () => 'user-sheet-1',
      setActiveSpreadsheetId: vi.fn(),
    })

    const response = await getHandler({} as any)

    expect(mockGet).toHaveBeenCalledWith({
      spreadsheetId: 'user-sheet-1',
      range: 'Chips!A:ZZ',
      majorDimension: 'COLUMNS',
    })
    expect(response).toEqual([
      { id: 'Strategies', values: ['Breakout', 'Pullback'] },
      { id: 'Emotions', values: ['Disciplined', 'FOMO'] },
    ])
  })

  it('returns empty config for user without an active Journal and mock chips for guest fallback', async () => {
    vi.mocked(sessionContextMod.resolveSessionContext).mockResolvedValueOnce({
      mode: 'user',
      user: { email: 'newuser@gmail.com', isGuest: false },
      activeSpreadsheetId: null,
      canPersist: true,
      canUploadMedia: true,
      needsReauth: false,
      toClientContext: vi.fn(),
      getGoogleAuthClient: vi.fn(),
      getGoogleSheetsClient: vi.fn(),
      getJournalManifestStore: vi.fn(),
      resolveActiveSpreadsheetId: async () => null,
      setActiveSpreadsheetId: vi.fn(),
    })
    expect(await getHandler({} as any)).toEqual([])

    vi.mocked(sessionContextMod.resolveSessionContext).mockResolvedValueOnce({
      mode: 'guest',
      user: { email: 'guest@portfolio.demo', isGuest: true },
      activeSpreadsheetId: null,
      canPersist: false,
      canUploadMedia: false,
      needsReauth: false,
      toClientContext: vi.fn(),
      getGoogleAuthClient: vi.fn(),
      getGoogleSheetsClient: vi.fn(),
      getJournalManifestStore: vi.fn(),
      resolveActiveSpreadsheetId: async () => null,
      setActiveSpreadsheetId: vi.fn(),
    })
    expect(await getHandler({} as any)).toEqual(DEFAULT_MOCK_CHIPS)
  })

  it('sandboxes PUT /api/config in guest/demo mode without touching Google Sheets', async () => {
    const clearMock = vi.fn()
    const updateMock = vi.fn()

    vi.mocked(readBody).mockResolvedValue([{ id: 'Strategies', values: ['Test'] }])
    vi.mocked(sessionContextMod.resolveSessionContext).mockResolvedValue({
      mode: 'guest',
      user: { email: 'guest@portfolio.demo', isGuest: true },
      activeSpreadsheetId: 'demo-sheet-1',
      canPersist: false,
      canUploadMedia: false,
      needsReauth: false,
      toClientContext: vi.fn(),
      getGoogleAuthClient: vi.fn(),
      getGoogleSheetsClient: async () => ({ spreadsheets: { values: { clear: clearMock, update: updateMock } } }) as any,
      getJournalManifestStore: vi.fn(),
      resolveActiveSpreadsheetId: async () => 'demo-sheet-1',
      setActiveSpreadsheetId: vi.fn(),
    })

    const res = await putHandler({} as any)
    expect(res).toEqual({ success: true })
    expect(clearMock).not.toHaveBeenCalled()
    expect(updateMock).not.toHaveBeenCalled()
  })
})
