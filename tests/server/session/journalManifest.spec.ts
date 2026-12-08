import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  createJournalManifestStore,
  InMemoryJournalManifestAdapter,
  DriveAppDataManifestAdapter,
  JournalNotFoundError,
  type DriveAppDataClient,
} from '~/server/session/journalManifest'

describe('JournalManifestStore', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-03T10:00:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('bootstraps an accessible configured spreadsheet once on first login and skips when inaccessible', async () => {
    const adapter = new InMemoryJournalManifestAdapter(null)
    const store = createJournalManifestStore(adapter)

    const manifest = await store.ensureBootstrapped({
      candidateSpreadsheetId: 'sheet-abc',
      checkAccess: async (id) => ({ accessible: id === 'sheet-abc', title: 'Swing Journal' }),
    })

    expect(manifest).toEqual({
      activeJournalId: 'sheet-abc',
      journals: [
        {
          id: 'sheet-abc',
          title: 'Swing Journal',
          lastOpenedAt: '2026-12-03T10:00:00.000Z',
        },
      ],
    })

    // Subsequent bootstrap must not overwrite an existing manifest even if candidate changes
    const second = await store.ensureBootstrapped({
      candidateSpreadsheetId: 'sheet-other',
      checkAccess: async () => ({ accessible: true, title: 'Other' }),
    })
    expect(second.activeJournalId).toBe('sheet-abc')

    // Inaccessible candidate initializes an empty manifest so UI prompts user to connect/create
    const emptyStore = createJournalManifestStore(new InMemoryJournalManifestAdapter(null))
    const emptyManifest = await emptyStore.ensureBootstrapped({
      candidateSpreadsheetId: 'inaccessible-id',
      checkAccess: async () => ({ accessible: false }),
    })
    expect(emptyManifest).toEqual({ activeJournalId: null, journals: [] })
  })

  it('registers, switches, unlinks Journals, and raises JournalNotFoundError on unknown IDs', async () => {
    const adapter = new InMemoryJournalManifestAdapter(null)
    const store = createJournalManifestStore(adapter)

    await store.registerJournal({ id: 'sheet-1', title: 'Swing Account' })
    vi.setSystemTime(new Date('2026-12-03T11:00:00.000Z'))
    await store.registerJournal({ id: 'sheet-2', title: 'Prop Challenge' })

    let manifest = await store.getManifest()
    expect(manifest.activeJournalId).toBe('sheet-2')
    expect(manifest.journals.map(j => j.id)).toEqual(['sheet-2', 'sheet-1'])

    vi.setSystemTime(new Date('2026-12-03T12:00:00.000Z'))
    manifest = await store.switchActiveJournal('sheet-1')
    expect(manifest.activeJournalId).toBe('sheet-1')
    expect(manifest.journals.find(j => j.id === 'sheet-1')?.lastOpenedAt).toBe('2026-12-03T12:00:00.000Z')

    await expect(store.switchActiveJournal('missing-sheet')).rejects.toThrow(JournalNotFoundError)
    await expect(store.unlinkJournal('missing-sheet')).rejects.toMatchObject({ statusCode: 404 })

    // Unlinking active sheet promotes remaining Journal without touching any Sheets resource
    manifest = await store.unlinkJournal('sheet-1')
    expect(manifest.activeJournalId).toBe('sheet-2')
    expect(manifest.journals.map(j => j.id)).toEqual(['sheet-2'])

    manifest = await store.unlinkJournal('sheet-2')
    expect(manifest).toEqual({ activeJournalId: null, journals: [] })
  })

  it('persists and updates journals.json inside Google Drive appDataFolder via DriveAppDataManifestAdapter', async () => {
    const appDataFiles = new Map<string, { name: string; content: string }>()
    let nextFileId = 1

    const fakeDrive: DriveAppDataClient = {
      files: {
        list: async ({ spaces } = {}) => {
          expect(spaces).toBe('appDataFolder')
          return {
            data: {
              files: Array.from(appDataFiles.entries()).map(([id, f]) => ({ id, name: f.name })),
            },
          }
        },
        get: async ({ fileId } = {}) => ({
          data: JSON.parse(appDataFiles.get(fileId || '')?.content || '{}'),
        }),
        create: async ({ requestBody, media } = {}) => {
          expect(requestBody?.parents).toEqual(['appDataFolder'])
          const id = `file-${nextFileId++}`
          appDataFiles.set(id, {
            name: requestBody?.name || '',
            content: String(media?.body || ''),
          })
          return { data: { id } }
        },
        update: async ({ fileId, media } = {}) => {
          const existing = appDataFiles.get(fileId || '')
          if (existing) {
            existing.content = String(media?.body || '')
          }
          return { data: { id: fileId || null } }
        },
      },
    }

    const store = createJournalManifestStore(new DriveAppDataManifestAdapter(fakeDrive))
    expect(await store.getManifest()).toEqual({ activeJournalId: null, journals: [] })

    await store.registerJournal({ id: 'drive-sheet-1', title: 'Main Journal' })
    await store.registerJournal({ id: 'drive-sheet-2', title: 'FX Journal' })

    // Re-reading from a fresh store instance using the same Drive storage loads persisted manifest
    const freshStore = createJournalManifestStore(new DriveAppDataManifestAdapter(fakeDrive))
    const loaded = await freshStore.getManifest()
    expect(loaded.activeJournalId).toBe('drive-sheet-2')
    expect(loaded.journals.map(j => j.title)).toEqual(['FX Journal', 'Main Journal'])
    expect(appDataFiles.size).toBe(1)
  })
})
