import { describe, it, expect, vi, beforeEach } from 'vitest'
import getSettingsHandler from '../../../../server/api/settings/index.get'
import postSettingsHandler from '../../../../server/api/settings/index.post'
import * as sessionContextMod from '../../../../server/session/sessionContext'
import { readBody } from 'h3'

vi.mock('h3', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    defineEventHandler: (fn: any) => fn,
    readBody: vi.fn(),
  }
})

vi.mock('../../../../server/session/sessionContext', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    resolveSessionContext: vi.fn(),
  }
})

describe('Settings API (/api/settings)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('reads and writes Settings from the authenticated user OAuth Sheets client', async () => {
    const getMock = vi.fn().mockResolvedValue({
      data: {
        values: [
          ['Key', 'Value'],
          ['chip_layout', JSON.stringify({ panels: [{ id: 'p1', title: 'Execution', categories: ['Strategies'] }] })],
        ],
      },
    })
    const updateMock = vi.fn().mockResolvedValue({ data: {} })
    const sheetsGetMock = vi.fn().mockResolvedValue({
      data: { sheets: [{ properties: { title: 'Settings' } }] },
    })

    vi.mocked(sessionContextMod.resolveSessionContext).mockResolvedValue({
      mode: 'user',
      user: { email: 'trader@gmail.com', isGuest: false },
      activeSpreadsheetId: 'user-sheet-9',
      canPersist: true,
      canUploadMedia: true,
      needsReauth: false,
      toClientContext: vi.fn(),
      getGoogleAuthClient: vi.fn(),
      getGoogleSheetsClient: async () => ({
        spreadsheets: {
          get: sheetsGetMock,
          values: { get: getMock, update: updateMock, append: vi.fn() },
        },
      }) as any,
      getJournalManifestStore: vi.fn(),
      resolveActiveSpreadsheetId: async () => 'user-sheet-9',
      setActiveSpreadsheetId: vi.fn(),
    })

    const settings = await getSettingsHandler({} as any)
    expect(settings.chip_layout.panels).toHaveLength(1)
    expect(getMock).toHaveBeenCalledWith({
      spreadsheetId: 'user-sheet-9',
      range: 'Settings!A:B',
    })

    vi.mocked(readBody).mockResolvedValue({ key: 'chip_layout', value: { panels: [] } })
    const saved = await postSettingsHandler({} as any)
    expect(saved).toEqual({ success: true })
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        spreadsheetId: 'user-sheet-9',
        range: 'Settings!B2',
      })
    )
  })

  it('prevents guest/demo writes to Settings while returning sandbox success', async () => {
    const updateMock = vi.fn()
    vi.mocked(readBody).mockResolvedValue({ key: 'chip_layout', value: { panels: [] } })
    vi.mocked(sessionContextMod.resolveSessionContext).mockResolvedValue({
      mode: 'demo',
      user: { email: 'guest@portfolio.demo', isGuest: true },
      activeSpreadsheetId: 'demo-sheet-1',
      canPersist: false,
      canUploadMedia: false,
      needsReauth: false,
      toClientContext: vi.fn(),
      getGoogleAuthClient: vi.fn(),
      getGoogleSheetsClient: async () => ({ spreadsheets: { values: { update: updateMock } } }) as any,
      getJournalManifestStore: vi.fn(),
      resolveActiveSpreadsheetId: async () => 'demo-sheet-1',
      setActiveSpreadsheetId: vi.fn(),
    })

    expect(await postSettingsHandler({} as any)).toEqual({ success: true })
    expect(updateMock).not.toHaveBeenCalled()
  })
})
