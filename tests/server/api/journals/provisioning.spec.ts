import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readBody } from 'h3'
import { createJournalManifestStore, InMemoryJournalManifestAdapter } from '../../../../server/session/journalManifest'
import * as sessionContextMod from '../../../../server/session/sessionContext'
import {
  InvalidSpreadsheetInputError,
  PopulatedSheetConflictError,
  SpreadsheetAccessError,
  defaultSpreadsheetBootstrapper,
} from '../../../../server/bootstrap/spreadsheetBootstrapper'
import attachHandler from '../../../../server/api/journals/attach.post'
import initializeHandler from '../../../../server/api/journals/initialize.post'
import createHandler from '../../../../server/api/journals/create.post'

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
    invalidateSessionContextCache: vi.fn(),
  }
})

describe('Journal provisioning API routes (/attach, /initialize, /create)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.restoreAllMocks()
  })

  function setupUserContext(initialActive: string | null = null) {
    const adapter = new InMemoryJournalManifestAdapter({
      activeJournalId: initialActive,
      journals: [],
    })
    const store = createJournalManifestStore(adapter, () => new Date('2026-12-03T18:00:00.000Z'))
    const setActiveSpreadsheetId = vi.fn(async () => {})
    const fakeSheetsClient = { kind: 'user-sheets-client' } as any

    vi.mocked(sessionContextMod.resolveSessionContext).mockResolvedValue({
      mode: 'user',
      user: { email: 'trader@gmail.com', isGuest: false },
      activeSpreadsheetId: initialActive,
      canPersist: true,
      canUploadMedia: true,
      needsReauth: false,
      toClientContext: vi.fn(),
      getGoogleAuthClient: vi.fn(),
      getGoogleSheetsClient: async () => fakeSheetsClient,
      getJournalManifestStore: async () => store,
      resolveActiveSpreadsheetId: async () => initialActive,
      setActiveSpreadsheetId,
    })

    return { store, setActiveSpreadsheetId, fakeSheetsClient }
  }

  function setupSandboxContext() {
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
  }

  it('rejects guest and demo sessions with 403 across attach, initialize, and create', async () => {
    setupSandboxContext()

    vi.mocked(readBody).mockResolvedValue({ sheetUrlOrId: 'sheet-1' })
    await expect(attachHandler({} as any)).rejects.toMatchObject({ statusCode: 403 })
    await expect(initializeHandler({} as any)).rejects.toMatchObject({ statusCode: 403 })

    vi.mocked(readBody).mockResolvedValue({ title: 'My Journal' })
    await expect(createHandler({} as any)).rejects.toMatchObject({ statusCode: 403 })
  })

  it('POST /api/journals/attach extracts ID, registers journal in manifest, and activates it', async () => {
    const { store, setActiveSpreadsheetId, fakeSheetsClient } = setupUserContext()
    const attachSpy = vi.spyOn(defaultSpreadsheetBootstrapper, 'attachExisting').mockResolvedValue({
      spreadsheetId: 'sheet-existing-1',
      title: 'Live FX Journal',
      createdTabs: ['Settings'],
    })

    vi.mocked(readBody).mockResolvedValue({
      sheetUrlOrId: 'https://docs.google.com/spreadsheets/d/sheet-existing-1/edit#gid=0',
    })

    const res = await attachHandler({} as any)
    expect(attachSpy).toHaveBeenCalledWith(
      fakeSheetsClient,
      'https://docs.google.com/spreadsheets/d/sheet-existing-1/edit#gid=0'
    )
    expect(res.activeJournalId).toBe('sheet-existing-1')
    expect(res.journals.map(j => ({ id: j.id, title: j.title }))).toEqual([
      { id: 'sheet-existing-1', title: 'Live FX Journal' },
    ])
    expect(setActiveSpreadsheetId).toHaveBeenCalledWith('sheet-existing-1')

    const saved = await store.getManifest()
    expect(saved.activeJournalId).toBe('sheet-existing-1')
  })

  it('maps 400 invalid input, 403/404 access failures, and 409 populated-sheet conflicts cleanly', async () => {
    setupUserContext()

    vi.spyOn(defaultSpreadsheetBootstrapper, 'attachExisting')
      .mockRejectedValueOnce(new InvalidSpreadsheetInputError('Invalid URL'))
      .mockRejectedValueOnce(new SpreadsheetAccessError(404, 'Not found'))

    vi.mocked(readBody).mockResolvedValue({ sheetUrlOrId: 'https://example.com/bad' })
    await expect(attachHandler({} as any)).rejects.toMatchObject({ statusCode: 400 })

    vi.mocked(readBody).mockResolvedValue({ sheetUrlOrId: 'missing-sheet' })
    await expect(attachHandler({} as any)).rejects.toMatchObject({ statusCode: 404 })

    const initSpy = vi.spyOn(defaultSpreadsheetBootstrapper, 'initializeSchema')
      .mockRejectedValueOnce(new PopulatedSheetConflictError())
      .mockResolvedValueOnce({
        spreadsheetId: 'sheet-init-1',
        title: 'Reset Sheet',
        createdTabs: [],
      })

    vi.mocked(readBody).mockResolvedValue({ sheetUrlOrId: 'sheet-init-1', forceOverwrite: false })
    await expect(initializeHandler({} as any)).rejects.toMatchObject({ statusCode: 409 })

    vi.mocked(readBody).mockResolvedValue({ sheetUrlOrId: 'sheet-init-1', forceOverwrite: true })
    const initialized = await initializeHandler({} as any)
    expect(initSpy).toHaveBeenLastCalledWith(expect.anything(), 'sheet-init-1', { forceOverwrite: true })
    expect(initialized.activeJournalId).toBe('sheet-init-1')
  })

  it('POST /api/journals/create validates title, provisions new sheet, registers, and activates it', async () => {
    const { setActiveSpreadsheetId, fakeSheetsClient } = setupUserContext()
    const createSpy = vi.spyOn(defaultSpreadsheetBootstrapper, 'createJournal').mockResolvedValue({
      spreadsheetId: 'brand-new-1',
      title: '2026 Futures',
      createdTabs: ['Master', 'Chips', 'Settings'],
    })

    vi.mocked(readBody).mockResolvedValue({ title: '2026 Futures' })
    const res = await createHandler({} as any)

    expect(createSpy).toHaveBeenCalledWith(fakeSheetsClient, '2026 Futures')
    expect(res.activeJournalId).toBe('brand-new-1')
    expect(setActiveSpreadsheetId).toHaveBeenCalledWith('brand-new-1')
  })
})
