import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createJournalManifestStore, InMemoryJournalManifestAdapter } from '../../../../server/session/journalManifest'
import * as sessionContextMod from '../../../../server/session/sessionContext'
import listHandler from '../../../../server/api/journals/index.get'
import switchHandler from '../../../../server/api/journals/switch.post'
import unlinkHandler from '../../../../server/api/journals/[id].delete'
import { readBody, getRouterParam } from 'h3'

vi.mock('h3', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    defineEventHandler: (fn: any) => fn,
    readBody: vi.fn(),
    getRouterParam: vi.fn(),
  }
})

vi.mock('../../../../server/session/sessionContext', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    resolveSessionContext: vi.fn(),
    invalidateSessionContextCache: vi.fn(),
  }
})

describe('Journals API endpoints', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('lists, switches, and unlinks Journals via JournalManifestStore and updates session activeSpreadsheetId', async () => {
    const adapter = new InMemoryJournalManifestAdapter({
      activeJournalId: 'sheet-1',
      journals: [
        { id: 'sheet-1', title: 'Swing Account', lastOpenedAt: '2026-12-01T00:00:00.000Z' },
        { id: 'sheet-2', title: 'Options Journal', lastOpenedAt: '2026-12-02T00:00:00.000Z' },
      ],
    })
    const store = createJournalManifestStore(adapter, () => new Date('2026-12-03T15:00:00.000Z'))
    let sessionActiveId: string | null = 'sheet-1'
    const setActiveSpreadsheetId = vi.fn(async (nextId: string | null) => {
      sessionActiveId = nextId
    })

    vi.mocked(sessionContextMod.resolveSessionContext).mockResolvedValue({
      mode: 'user',
      user: { email: 'user@gmail.com', isGuest: false },
      activeSpreadsheetId: sessionActiveId,
      canPersist: true,
      canUploadMedia: true,
      needsReauth: false,
      toClientContext: vi.fn(),
      getGoogleAuthClient: vi.fn(),
      getGoogleSheetsClient: vi.fn(),
      getJournalManifestStore: async () => store,
      resolveActiveSpreadsheetId: async () => sessionActiveId,
      setActiveSpreadsheetId,
    })

    const listed = await listHandler({} as any)
    expect(listed.activeJournalId).toBe('sheet-1')
    expect(listed.journals).toHaveLength(2)

    vi.mocked(readBody).mockResolvedValue({ journalId: 'sheet-2' })
    const switched = await switchHandler({} as any)
    expect(switched.activeJournalId).toBe('sheet-2')
    expect(setActiveSpreadsheetId).toHaveBeenCalledWith('sheet-2')

    vi.mocked(getRouterParam).mockReturnValue('sheet-2')
    const afterUnlink = await unlinkHandler({} as any)
    expect(afterUnlink.activeJournalId).toBe('sheet-1')
    expect(afterUnlink.journals.map(j => j.id)).toEqual(['sheet-1'])
    expect(setActiveSpreadsheetId).toHaveBeenCalledWith('sheet-1')
  })

  it('blocks Journal switch and unlink in guest or demo mode with 403', async () => {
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

    vi.mocked(readBody).mockResolvedValue({ journalId: 'sheet-2' })
    await expect(switchHandler({} as any)).rejects.toMatchObject({ statusCode: 403 })

    vi.mocked(getRouterParam).mockReturnValue('demo-sheet-1')
    await expect(unlinkHandler({} as any)).rejects.toMatchObject({ statusCode: 403 })
  })
})
