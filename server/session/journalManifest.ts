import type { JournalEntry, JournalManifest } from '~/types'

export const JOURNAL_MANIFEST_FILENAME = 'journals.json'

/** Error raised when referencing a Journal not present in the user's manifest. */
export class JournalNotFoundError extends Error {
  readonly statusCode = 404

  constructor(journalId: string) {
    super(`Journal with ID ${journalId} not found.`)
    this.name = 'JournalNotFoundError'
  }
}

export interface DriveAppDataClient {
  files: {
    list(params?: {
      spaces?: string
      q?: string
      fields?: string
      pageSize?: number
    }): Promise<{ data: { files?: Array<{ id?: string | null; name?: string | null }> } }>
    get(params?: {
      fileId?: string
      alt?: string
      fields?: string
    }): Promise<{ data: unknown }>
    create(params?: {
      requestBody?: { name?: string | null; parents?: string[] | null }
      media?: { mimeType?: string; body?: unknown }
      fields?: string
    }): Promise<{ data: { id?: string | null } }>
    update(params?: {
      fileId?: string
      media?: { mimeType?: string; body?: unknown }
      fields?: string
    }): Promise<{ data: { id?: string | null } }>
  }
}

export interface JournalManifestStorageAdapter {
  read(): Promise<JournalManifest | null>
  write(manifest: JournalManifest): Promise<JournalManifest>
}

export interface BootstrapOptions {
  candidateSpreadsheetId?: string | null
  checkAccess?: (spreadsheetId: string) => Promise<{ accessible: boolean; title?: string }>
}

export interface JournalManifestStore {
  getManifest(): Promise<JournalManifest>
  ensureBootstrapped(options?: BootstrapOptions): Promise<JournalManifest>
  registerJournal(entry: { id: string; title: string }, activate?: boolean): Promise<JournalManifest>
  switchActiveJournal(id: string): Promise<JournalManifest>
  unlinkJournal(id: string): Promise<JournalManifest>
}

function emptyManifest(): JournalManifest {
  return {
    activeJournalId: null,
    journals: [],
  }
}

function normalizeManifest(raw: unknown, fallbackNowIso: string): JournalManifest {
  if (!raw || typeof raw !== 'object') return emptyManifest()
  const record = raw as { activeJournalId?: unknown; journals?: unknown }
  const seen = new Set<string>()
  const journals: JournalEntry[] = []

  if (Array.isArray(record.journals)) {
    for (const item of record.journals) {
      if (!item || typeof item !== 'object') continue
      const candidate = item as { id?: unknown; title?: unknown; lastOpenedAt?: unknown }
      const id = typeof candidate.id === 'string' ? candidate.id.trim() : ''
      if (!id || seen.has(id)) continue
      seen.add(id)
      const title = typeof candidate.title === 'string' && candidate.title.trim() ? candidate.title.trim() : 'Untitled Journal'
      const lastOpenedAt = typeof candidate.lastOpenedAt === 'string' && candidate.lastOpenedAt.trim()
        ? candidate.lastOpenedAt
        : fallbackNowIso
      journals.push({ id, title, lastOpenedAt })
    }
  }

  const rawActive = typeof record.activeJournalId === 'string' ? record.activeJournalId.trim() : ''
  const activeJournalId = rawActive && journals.some(j => j.id === rawActive)
    ? rawActive
    : (journals[0]?.id ?? null)

  return { activeJournalId, journals }
}

/**
 * In-memory Journal manifest adapter for tests without Google Drive transport calls.
 */
export class InMemoryJournalManifestAdapter implements JournalManifestStorageAdapter {
  private manifest: JournalManifest | null

  constructor(initial: JournalManifest | null = null) {
    this.manifest = initial ? structuredClone(initial) : null
  }

  async read(): Promise<JournalManifest | null> {
    return this.manifest ? structuredClone(this.manifest) : null
  }

  async write(manifest: JournalManifest): Promise<JournalManifest> {
    this.manifest = structuredClone(manifest)
    return structuredClone(this.manifest)
  }
}

/**
 * Persists `journals.json` inside the authenticated user's hidden Google Drive `appDataFolder`.
 */
export class DriveAppDataManifestAdapter implements JournalManifestStorageAdapter {
  private readonly drive: DriveAppDataClient

  constructor(drive: DriveAppDataClient) {
    this.drive = drive
  }

  private async findManifestFileId(): Promise<string | null> {
    const res = await this.drive.files.list({
      spaces: 'appDataFolder',
      q: `name = '${JOURNAL_MANIFEST_FILENAME}' and trashed = false`,
      fields: 'files(id, name)',
      pageSize: 5,
    })
    return res.data.files?.[0]?.id ?? null
  }

  async read(): Promise<JournalManifest | null> {
    const fileId = await this.findManifestFileId()
    if (!fileId) return null

    const fileRes = await this.drive.files.get({
      fileId,
      alt: 'media',
    })

    const data = fileRes.data
    if (typeof data === 'string') {
      try {
        return normalizeManifest(JSON.parse(data), new Date().toISOString())
      } catch {
        return emptyManifest()
      }
    }
    return normalizeManifest(data, new Date().toISOString())
  }

  async write(manifest: JournalManifest): Promise<JournalManifest> {
    const body = JSON.stringify(manifest)
    const fileId = await this.findManifestFileId()

    if (fileId) {
      await this.drive.files.update({
        fileId,
        media: {
          mimeType: 'application/json',
          body,
        },
      })
    } else {
      await this.drive.files.create({
        requestBody: {
          name: JOURNAL_MANIFEST_FILENAME,
          parents: ['appDataFolder'],
        },
        media: {
          mimeType: 'application/json',
          body,
        },
        fields: 'id',
      })
    }

    return structuredClone(manifest)
  }
}

export function createJournalManifestStore(
  adapter: JournalManifestStorageAdapter,
  now: () => Date = () => new Date()
): JournalManifestStore {
  return {
    async getManifest(): Promise<JournalManifest> {
      const existing = await adapter.read()
      return existing ? normalizeManifest(existing, now().toISOString()) : emptyManifest()
    },

    async ensureBootstrapped(options: BootstrapOptions = {}): Promise<JournalManifest> {
      const nowIso = now().toISOString()
      const existing = await adapter.read()
      if (existing !== null) {
        return normalizeManifest(existing, nowIso)
      }

      const candidateId = options.candidateSpreadsheetId?.trim() || ''
      if (candidateId && options.checkAccess) {
        try {
          const check = await options.checkAccess(candidateId)
          if (check.accessible) {
            return adapter.write({
              activeJournalId: candidateId,
              journals: [
                {
                  id: candidateId,
                  title: check.title?.trim() || 'Primary Journal',
                  lastOpenedAt: nowIso,
                },
              ],
            })
          }
        } catch {
          // Treat inaccessible runtime default cleanly as unset manifest
        }
      }

      return adapter.write(emptyManifest())
    },

    async registerJournal(entry: { id: string; title: string }, activate = true): Promise<JournalManifest> {
      const nowIso = now().toISOString()
      const current = normalizeManifest(await adapter.read(), nowIso)
      const id = entry.id.trim()
      const title = entry.title.trim() || 'Untitled Journal'

      const existingIdx = current.journals.findIndex(j => j.id === id)
      const nextEntry: JournalEntry = { id, title, lastOpenedAt: nowIso }

      if (existingIdx >= 0) {
        current.journals[existingIdx] = nextEntry
      } else {
        current.journals.unshift(nextEntry)
      }

      if (activate || !current.activeJournalId) {
        current.activeJournalId = id
      }

      return adapter.write(current)
    },

    async switchActiveJournal(id: string): Promise<JournalManifest> {
      const nowIso = now().toISOString()
      const current = normalizeManifest(await adapter.read(), nowIso)
      const targetId = id.trim()
      const target = current.journals.find(j => j.id === targetId)

      if (!target) {
        throw new JournalNotFoundError(targetId)
      }

      target.lastOpenedAt = nowIso
      current.activeJournalId = target.id
      return adapter.write(current)
    },

    async unlinkJournal(id: string): Promise<JournalManifest> {
      const nowIso = now().toISOString()
      const current = normalizeManifest(await adapter.read(), nowIso)
      const targetId = id.trim()
      const idx = current.journals.findIndex(j => j.id === targetId)

      if (idx === -1) {
        throw new JournalNotFoundError(targetId)
      }

      current.journals.splice(idx, 1)

      if (current.activeJournalId === targetId) {
        const sortedRemaining = [...current.journals].sort((a, b) =>
          b.lastOpenedAt.localeCompare(a.lastOpenedAt)
        )
        current.activeJournalId = sortedRemaining[0]?.id ?? null
      }

      return adapter.write(current)
    },
  }
}
