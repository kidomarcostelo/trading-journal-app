import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  DriveMediaStore,
  InvalidMediaUploadError,
  MAX_SCREENSHOT_BYTES,
  MediaAccessError,
  MediaNotFoundError,
  MediaPayloadTooLargeError,
  type DriveMediaClient,
} from '../../../server/media/driveMediaStore'
import type { Trade } from '../../../types'

interface FakeDriveEntry {
  id: string
  name: string
  mimeType: string
  parents?: string[]
  trashed?: boolean
  bytes?: Buffer
}

function createInMemoryDriveClient(initialEntries: FakeDriveEntry[] = []) {
  let seq = 100
  const entries = new Map<string, FakeDriveEntry>(initialEntries.map(item => [item.id, { ...item }]))
  const createCalls: unknown[] = []
  const updateCalls: Array<{ fileId: string; requestBody: { trashed?: boolean } }> = []
  const errorOverrides = new Map<string, { code: number; message: string }>()

  const client: DriveMediaClient = {
    files: {
      async list({ q }) {
        const list = Array.from(entries.values()).filter(entry => !entry.trashed)
        if (q?.includes("name = 'Trading Journal'")) {
          return {
            data: {
              files: list.filter(
                entry => entry.mimeType === 'application/vnd.google-apps.folder' && entry.name === 'Trading Journal'
              ),
            },
          }
        }
        if (q?.includes("name = 'Screenshots'")) {
          return {
            data: {
              files: list.filter(
                entry =>
                  entry.mimeType === 'application/vnd.google-apps.folder' &&
                  entry.name === 'Screenshots' &&
                  entry.parents?.some(parentId => q.includes(`'${parentId}' in parents`))
              ),
            },
          }
        }
        return { data: { files: list } }
      },
      async create(params) {
        createCalls.push(params)
        seq += 1
        const id = `drive-file-${seq}`
        let bytes: Buffer | undefined
        if (params.media?.body) {
          if (Buffer.isBuffer(params.media.body)) {
            bytes = params.media.body
          } else {
            const chunks: Buffer[] = []
            for await (const chunk of params.media.body) {
              chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
            }
            bytes = Buffer.concat(chunks)
          }
        }
        const created: FakeDriveEntry = {
          id,
          name: params.requestBody.name,
          mimeType: params.media?.mimeType || params.requestBody.mimeType || 'application/octet-stream',
          parents: params.requestBody.parents,
          trashed: false,
          bytes,
        }
        entries.set(id, created)
        return {
          data: {
            id: created.id,
            name: created.name,
            mimeType: created.mimeType,
            parents: created.parents,
            trashed: false,
          },
        }
      },
      async get(params) {
        const errOverride = errorOverrides.get(params.fileId)
        if (errOverride) {
          throw Object.assign(new Error(errOverride.message), { code: errOverride.code })
        }
        const entry = entries.get(params.fileId)
        if (!entry) {
          throw Object.assign(new Error('File not found'), { code: 404 })
        }
        if (params.alt === 'media') {
          return {
            data: entry.bytes ? Uint8Array.from(entry.bytes).buffer : new ArrayBuffer(0),
          }
        }
        return {
          data: {
            id: entry.id,
            name: entry.name,
            mimeType: entry.mimeType,
            trashed: Boolean(entry.trashed),
          },
        }
      },
      async update({ fileId, requestBody }) {
        const errOverride = errorOverrides.get(fileId)
        if (errOverride) {
          throw Object.assign(new Error(errOverride.message), { code: errOverride.code })
        }
        const entry = entries.get(fileId)
        if (!entry) {
          throw Object.assign(new Error('File not found'), { code: 404 })
        }
        updateCalls.push({ fileId, requestBody })
        if (requestBody.trashed !== undefined) {
          entry.trashed = requestBody.trashed
        }
        return { data: { id: entry.id, trashed: entry.trashed } }
      },
    },
  }

  return { client, entries, createCalls, updateCalls, errorOverrides }
}

describe('DriveMediaStore', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('creates Trading Journal/Screenshots folder hierarchy once without duplicates and uploads privately', async () => {
    const { client, entries, createCalls } = createInMemoryDriveClient()
    const store = new DriveMediaStore(client)
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])

    const first = await store.uploadScreenshot(
      { buffer: pngBytes, mimeType: 'image/png', filename: 'setup.png' },
      { tradeId: 'trade-1', kind: 'before' }
    )

    expect(first).toEqual({
      fileId: 'drive-file-103',
      driveUrl: 'https://drive.google.com/file/d/drive-file-103/view',
      proxyUrl: '/api/media/drive/drive-file-103',
      mimeType: 'image/png',
    })

    // Second upload reuses existing hierarchy (only 1 new file created, zero extra folders)
    await store.uploadScreenshot(
      { buffer: pngBytes, mimeType: 'image/webp', filename: 'result.webp' },
      { tradeId: 'trade-1', kind: 'after' }
    )

    const folders = Array.from(entries.values()).filter(
      e => e.mimeType === 'application/vnd.google-apps.folder'
    )
    expect(folders.map(f => f.name)).toEqual(['Trading Journal', 'Screenshots'])
    expect(createCalls).toHaveLength(4) // 2 folders + 2 images

    // New DriveMediaStore re-discovers folders via list without duplicating them
    const freshStore = new DriveMediaStore(client)
    await freshStore.uploadScreenshot(
      { buffer: pngBytes, mimeType: 'image/jpeg', filename: 'extra.jpg' },
      { tradeId: 'trade-2', kind: 'before' }
    )
    expect(
      Array.from(entries.values()).filter(e => e.mimeType === 'application/vnd.google-apps.folder')
    ).toHaveLength(2)
  })

  it('rejects unsupported MIME types (400), empty files (400), and >10MB uploads (413)', async () => {
    const { client } = createInMemoryDriveClient()
    const store = new DriveMediaStore(client)

    await expect(
      store.uploadScreenshot({ buffer: Buffer.from('svg'), mimeType: 'image/svg+xml' })
    ).rejects.toBeInstanceOf(InvalidMediaUploadError)

    await expect(
      store.uploadScreenshot({ buffer: Buffer.alloc(0), mimeType: 'image/png' })
    ).rejects.toMatchObject({ statusCode: 400 })

    const oversized = Buffer.alloc(MAX_SCREENSHOT_BYTES + 1)
    await expect(
      store.uploadScreenshot({ buffer: oversized, mimeType: 'image/png' })
    ).rejects.toBeInstanceOf(MediaPayloadTooLargeError)
    await expect(
      store.uploadScreenshot({ buffer: oversized, mimeType: 'image/png' })
    ).rejects.toMatchObject({ statusCode: 413 })
  })

  it('streams private Drive file bytes and maps 403, 404, and trashed files cleanly', async () => {
    const sampleBytes = Buffer.from('fake-jpeg-binary-data')
    const { client, errorOverrides } = createInMemoryDriveClient([
      { id: 'img-1', name: 'chart.jpg', mimeType: 'image/jpeg', bytes: sampleBytes, trashed: false },
      { id: 'trashed-1', name: 'old.png', mimeType: 'image/png', bytes: sampleBytes, trashed: true },
    ])
    const store = new DriveMediaStore(client)

    const streamed = await store.streamFile('img-1')
    expect(streamed.mimeType).toBe('image/jpeg')
    expect(streamed.buffer.equals(sampleBytes)).toBe(true)

    await expect(store.streamFile('trashed-1')).rejects.toBeInstanceOf(MediaNotFoundError)
    await expect(store.streamFile('does-not-exist')).rejects.toMatchObject({ statusCode: 404 })

    errorOverrides.set('forbidden-id', { code: 403, message: 'Forbidden' })
    await expect(store.streamFile('forbidden-id')).rejects.toBeInstanceOf(MediaAccessError)
    await expect(store.streamFile('forbidden-id')).rejects.toMatchObject({ statusCode: 403 })
  })

  it('trashes unreferenced Drive screenshots while preserving shared references and ignoring external/403/404', async () => {
    const { client, entries, updateCalls, errorOverrides } = createInMemoryDriveClient([
      { id: 'orphan-1', name: 'orphan.png', mimeType: 'image/png', trashed: false },
      { id: 'shared-1', name: 'shared.png', mimeType: 'image/png', trashed: false },
    ])
    errorOverrides.set('unowned-403', { code: 403, message: 'Insufficient permission' })
    const store = new DriveMediaStore(client)

    const activeTrades: Array<Pick<Trade, 'beforePictures' | 'afterPictures'>> = [
      {
        beforePictures: ['https://drive.google.com/file/d/shared-1/view'],
        afterPictures: ['https://cdn.example.com/external.png'],
      },
    ]

    const outcomes = await store.trashIfUnreferenced(
      [
        'https://drive.google.com/file/d/orphan-1/view',
        'https://drive.google.com/open?id=shared-1',
        'https://drive.google.com/file/d/unowned-403/view',
        'https://drive.google.com/file/d/missing-404/view',
        'https://cdn.example.com/not-drive.png',
      ],
      activeTrades
    )

    expect(entries.get('orphan-1')?.trashed).toBe(true)
    expect(entries.get('shared-1')?.trashed).toBe(false)
    expect(updateCalls).toHaveLength(1)
    expect(outcomes).toEqual([
      { fileId: 'orphan-1', action: 'trashed' },
      { fileId: 'shared-1', action: 'preserved' },
      { fileId: 'unowned-403', action: 'ignored' },
      { fileId: 'missing-404', action: 'ignored' },
    ])
  })
})
