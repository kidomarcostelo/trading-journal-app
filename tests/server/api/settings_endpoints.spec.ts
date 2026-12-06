import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as settingsUtils from '../../../server/utils/settings'
import * as sessionContextMod from '../../../server/session/sessionContext'
import { readBody } from 'h3'
import getHandler from '../../../server/api/settings/index.get'
import postHandler from '../../../server/api/settings/index.post'

vi.mock('../../../server/utils/settings', () => ({
  getSettings: vi.fn(),
  saveSettings: vi.fn(),
}))

vi.mock('../../../server/session/sessionContext', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    resolveSessionContext: vi.fn(),
  }
})

vi.mock('h3', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...(actual as any),
    readBody: vi.fn(),
    defineEventHandler: (handler: any) => handler,
  }
})

describe('Settings API Endpoints', () => {
  const mockClient = {
    spreadsheets: {
      values: {
        get: vi.fn().mockResolvedValue({ data: { values: [] } }),
      },
    },
  } as any

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sessionContextMod.resolveSessionContext).mockResolvedValue({
      mode: 'user',
      user: { email: 'trader@gmail.com', isGuest: false },
      activeSpreadsheetId: 'sheet-123',
      canPersist: true,
      canUploadMedia: true,
      needsReauth: false,
      toClientContext: vi.fn(),
      getGoogleAuthClient: vi.fn(),
      getGoogleSheetsClient: async () => mockClient,
      getJournalManifestStore: vi.fn(),
      resolveActiveSpreadsheetId: async () => 'sheet-123',
      setActiveSpreadsheetId: vi.fn(),
    })
  })

  describe('GET /api/settings', () => {
    it('returns the chip_layout setting', async () => {
      vi.mocked(settingsUtils.getSettings).mockResolvedValue({
        chip_layout: { panels: [{ id: '1', title: 'Test', categories: ['A'] }] },
      })

      const response = await getHandler({} as any)

      expect(settingsUtils.getSettings).toHaveBeenCalledWith(mockClient, 'sheet-123')
      expect(response).toEqual({
        chip_layout: {
          panels: [{ id: '1', title: 'Test', categories: ['A'] }],
          visibleTradeFormChips: ['Strategies', 'Setups'],
        },
        strategyChecklists: {},
      })
    })

    it('returns default empty layout if setting is missing', async () => {
      vi.mocked(settingsUtils.getSettings).mockResolvedValue({})

      const response = await getHandler({} as any)

      expect(response).toEqual({
        chip_layout: {
          panels: [],
          visibleTradeFormChips: ['Strategies', 'Setups'],
        },
        strategyChecklists: {},
      })
    })
  })

  describe('POST /api/settings', () => {
    it('migrates legacy layout and saves canonical chip_layout setting', async () => {
      const mockBody = { strategy: ['C'], psychology: ['D'] }
      vi.mocked(readBody).mockResolvedValue(mockBody)

      await postHandler({} as any)

      expect(settingsUtils.saveSettings).toHaveBeenCalledWith(
        mockClient,
        'sheet-123',
        'chip_layout',
        expect.objectContaining({
          panels: [
            { id: 'strategy', title: 'Strategy & Tags', categories: ['C'] },
            { id: 'psychology', title: 'Psychology', categories: ['D'] },
          ],
          visibleTradeFormChips: ['Strategies', 'Setups'],
        })
      )
    })
  })
})
