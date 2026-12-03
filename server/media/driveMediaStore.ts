import crypto from 'node:crypto'
import { Readable } from 'node:stream'
import { createError } from 'h3'
import type { Trade } from '~/types'
import { extractDriveFileId, toDriveProxyUrl, toDriveViewUrl } from '../../utils/mediaUrls'
import type { TradeRepository } from '../repositories/tradeRepository'
import { getGoogleHttpStatus, rethrowSessionError } from '../session/sessionContext'

export const MAX_SCREENSHOT_BYTES = 10 * 1024 * 1024 // 10 MB

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
])

const MIME_TO_EXTENSION: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

const FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder'
const ROOT_FOLDER_NAME = 'Trading Journal'
const SCREENSHOTS_FOLDER_NAME = 'Screenshots'

export interface DriveMediaFileRecord {
  id?: string | null
  name?: string | null
  mimeType?: string | null
  size?: string | null
  trashed?: boolean | null
  parents?: string[] | null
}

export interface DriveMediaClient {
  files: {
    list(params: {
      q?: string
      spaces?: string
      fields?: string
      pageSize?: number
    }): Promise<{ data: { files?: DriveMediaFileRecord[] | null } }>
    create(params: {
      requestBody: {
        name: string
        mimeType?: string
        parents?: string[]
      }
      media?: {
        mimeType: string
        body: Readable | Buffer
      }
      fields?: string
    }): Promise<{ data: DriveMediaFileRecord }>
    get(
      params: { fileId: string; alt?: string; fields?: string },
      options?: { responseType?: 'stream' | 'arraybuffer' | 'json' }
    ): Promise<{ data: unknown; headers?: Record<string, string | string[] | undefined> }>
    update(params: {
      fileId: string
      requestBody: { trashed?: boolean }
      fields?: string
    }): Promise<{ data?: DriveMediaFileRecord }>
  }
}

export interface UploadScreenshotInput {
  buffer: Buffer
  mimeType: string
  filename?: string
  size?: number
}

export interface UploadScreenshotMeta {
  tradeId?: string
  kind?: 'before' | 'after'
}

export interface UploadedDriveScreenshot {
  fileId: string
  driveUrl: string
  proxyUrl: string
  mimeType: string
}

export interface StreamedDriveFile {
  fileId: string
  mimeType: string
  fileName: string
  isInlineSafe: boolean
  buffer: Buffer
}

export interface TrashOutcome {
  fileId: string
  action: 'trashed' | 'preserved' | 'ignored'
}

export class InvalidMediaUploadError extends Error {
  readonly statusCode = 400

  constructor(message: string) {
    super(message)
    this.name = 'InvalidMediaUploadError'
  }
}

export class MediaPayloadTooLargeError extends Error {
  readonly statusCode = 413

  constructor(message = 'Image exceeds the 10 MB maximum upload size.') {
    super(message)
    this.name = 'MediaPayloadTooLargeError'
  }
}

export class MediaNotFoundError extends Error {
  readonly statusCode = 404

  constructor(message = 'Screenshot file was not found in Google Drive.') {
    super(message)
    this.name = 'MediaNotFoundError'
  }
}

export class MediaAccessError extends Error {
  readonly statusCode: 403 | 404

  constructor(statusCode: 403 | 404, message: string) {
    super(message)
    this.name = 'MediaAccessError'
    this.statusCode = statusCode
  }
}

function rethrowMappedDriveError(
  error: unknown,
  forbiddenMessage: string
): never {
  if (
    error instanceof InvalidMediaUploadError ||
    error instanceof MediaPayloadTooLargeError ||
    error instanceof MediaNotFoundError ||
    error instanceof MediaAccessError
  ) {
    throw error
  }
  const status = getGoogleHttpStatus(error)
  if (status === 403) {
    throw new MediaAccessError(403, forbiddenMessage)
  }
  if (status === 404) {
    throw new MediaNotFoundError()
  }
  throw error
}

function collectDriveIdsFromTrades(
  trades: Array<Pick<Trade, 'beforePictures' | 'afterPictures'>>
): Set<string> {
  const ids = new Set<string>()
  for (const trade of trades) {
    for (const url of [...(trade.beforePictures || []), ...(trade.afterPictures || [])]) {
      const id = extractDriveFileId(url)
      if (id) ids.add(id)
    }
  }
  return ids
}

async function toBuffer(data: unknown): Promise<Buffer> {
  if (Buffer.isBuffer(data)) return data
  if (data instanceof ArrayBuffer) return Buffer.from(data)
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  if (typeof data === 'string') return Buffer.from(data)
  if (data && typeof (data as Readable).on === 'function') {
    const chunks: Buffer[] = []
    for await (const chunk of data as Readable) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    }
    return Buffer.concat(chunks)
  }
  return Buffer.alloc(0)
}

function buildScreenshotFileName(meta: UploadScreenshotMeta, mimeType: string, originalFilename?: string): string {
  const ext = MIME_TO_EXTENSION[mimeType] || 'png'
  const baseTrade = meta.tradeId?.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'trade'
  const kind = meta.kind === 'after' ? 'after' : 'before'
  const suffix = originalFilename
    ?.replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24)
  const unique = crypto.randomUUID().slice(0, 8)
  return suffix ? `${baseTrade}-${kind}-${suffix}-${unique}.${ext}` : `${baseTrade}-${kind}-${Date.now()}-${unique}.${ext}`
}

/**
 * Collect removed screenshot Drive URLs when replacing or deleting trades.
 */
export function collectRemovedScreenshotUrls(
  previousTrades: Array<Pick<Trade, 'beforePictures' | 'afterPictures'>>,
  updatedTrades: Array<Pick<Trade, 'beforePictures' | 'afterPictures'>>
): string[] {
  const stillOnMutatedTrades = collectDriveIdsFromTrades(updatedTrades)

  const removed: string[] = []
  for (const id of collectDriveIdsFromTrades(previousTrades)) {
    if (!stillOnMutatedTrades.has(id)) {
      removed.push(toDriveViewUrl(id))
    }
  }
  return removed
}

/**
 * Manages private trade screenshot uploads, folder hierarchy setup, authenticated streaming,
 * and unreferenced trash cleanup in a user's Google Drive (`drive.file` scope).
 */
export class DriveMediaStore {
  private readonly drive: DriveMediaClient
  private screenshotsFolderIdPromise: Promise<string> | null = null

  constructor(drive: DriveMediaClient) {
    this.drive = drive
  }

  private async findOrCreateFolder(name: string, parentId?: string): Promise<string> {
    const parentClause = parentId ? ` and '${parentId}' in parents` : ''
    const listRes = await this.drive.files.list({
      q: `mimeType = '${FOLDER_MIME_TYPE}' and name = '${name}'${parentClause} and trashed = false`,
      spaces: 'drive',
      fields: 'files(id, name)',
      pageSize: 10,
    })

    const existingId = listRes.data.files?.[0]?.id?.trim()
    if (existingId) return existingId

    const created = await this.drive.files.create({
      requestBody: {
        name,
        mimeType: FOLDER_MIME_TYPE,
        ...(parentId ? { parents: [parentId] } : {}),
      },
      fields: 'id, name',
    })

    const createdId = created.data.id?.trim()
    if (!createdId) {
      throw new Error(`Failed to create Drive folder '${name}'.`)
    }
    return createdId
  }

  async ensureScreenshotsFolderId(): Promise<string> {
    if (!this.screenshotsFolderIdPromise) {
      this.screenshotsFolderIdPromise = (async () => {
        const rootId = await this.findOrCreateFolder(ROOT_FOLDER_NAME)
        return this.findOrCreateFolder(SCREENSHOTS_FOLDER_NAME, rootId)
      })().catch((err: unknown) => {
        this.screenshotsFolderIdPromise = null
        throw err
      })
    }
    return this.screenshotsFolderIdPromise
  }

  async uploadScreenshot(
    file: UploadScreenshotInput,
    meta: UploadScreenshotMeta = {}
  ): Promise<UploadedDriveScreenshot> {
    const mimeType = file.mimeType.trim().toLowerCase()
    const byteLength = file.size ?? file.buffer.byteLength

    if (!file.buffer || file.buffer.byteLength === 0 || byteLength === 0) {
      throw new InvalidMediaUploadError('Uploaded image file is empty.')
    }
    if (byteLength > MAX_SCREENSHOT_BYTES || file.buffer.byteLength > MAX_SCREENSHOT_BYTES) {
      throw new MediaPayloadTooLargeError()
    }
    if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
      throw new InvalidMediaUploadError('Unsupported image format. Allowed types: PNG, JPEG, WEBP, GIF.')
    }

    try {
      const folderId = await this.ensureScreenshotsFolderId()
      const fileName = buildScreenshotFileName(meta, mimeType, file.filename)

      const created = await this.drive.files.create({
        requestBody: {
          name: fileName,
          parents: [folderId],
        },
        media: {
          mimeType,
          body: Readable.from(file.buffer),
        },
        fields: 'id, name, mimeType',
      })

      const fileId = created.data.id?.trim()
      if (!fileId) {
        throw new Error('Google Drive did not return a file ID for uploaded screenshot.')
      }

      return {
        fileId,
        driveUrl: toDriveViewUrl(fileId),
        proxyUrl: toDriveProxyUrl(fileId),
        mimeType,
      }
    } catch (error: unknown) {
      rethrowMappedDriveError(error, 'Permission denied uploading screenshot to Google Drive.')
    }
  }

  async streamFile(fileId: string): Promise<StreamedDriveFile> {
    const trimmedId = fileId.trim()
    if (!trimmedId || !/^[a-zA-Z0-9_-]+$/.test(trimmedId)) {
      throw new InvalidMediaUploadError('Invalid Drive file ID.')
    }

    try {
      const metaRes = await this.drive.files.get({
        fileId: trimmedId,
        fields: 'id, name, mimeType, size, trashed',
      })
      const meta = (metaRes.data || {}) as DriveMediaFileRecord
      if (meta.trashed) {
        throw new MediaNotFoundError()
      }

      const declaredSize = meta.size ? Number(meta.size) : 0
      if (Number.isFinite(declaredSize) && declaredSize > MAX_SCREENSHOT_BYTES) {
        throw new MediaPayloadTooLargeError('Drive screenshot exceeds the 10 MB proxy limit.')
      }

      const contentRes = await this.drive.files.get(
        { fileId: trimmedId, alt: 'media' },
        { responseType: 'arraybuffer' }
      )
      const buffer = await toBuffer(contentRes.data)
      if (buffer.byteLength > MAX_SCREENSHOT_BYTES) {
        throw new MediaPayloadTooLargeError('Drive screenshot exceeds the 10 MB proxy limit.')
      }

      const rawMime = meta.mimeType?.trim().toLowerCase() || ''
      const isInlineSafe = ALLOWED_IMAGE_MIME_TYPES.has(rawMime)

      return {
        fileId: trimmedId,
        mimeType: isInlineSafe ? rawMime : 'application/octet-stream',
        fileName: meta.name?.trim() || `${trimmedId}.bin`,
        isInlineSafe,
        buffer,
      }
    } catch (error: unknown) {
      rethrowMappedDriveError(error, 'You do not have permission to read this Drive screenshot.')
    }
  }

  /**
   * Move removed Drive screenshots to Trash when no remaining trade in the active Journal
   * references their fileId. Silently ignores external URLs, 403, and 404 responses.
   */
  async trashIfUnreferenced(
    removedUrlsOrIds: string[],
    activeTrades: Array<Pick<Trade, 'beforePictures' | 'afterPictures'>>
  ): Promise<TrashOutcome[]> {
    const candidates = new Set<string>()
    for (const raw of removedUrlsOrIds) {
      const id = extractDriveFileId(raw) ?? (/^[a-zA-Z0-9_-]+$/.test(raw.trim()) ? raw.trim() : null)
      if (id) candidates.add(id)
    }

    if (candidates.size === 0) return []

    const referenced = collectDriveIdsFromTrades(activeTrades)

    const outcomes: TrashOutcome[] = []
    for (const fileId of candidates) {
      if (referenced.has(fileId)) {
        outcomes.push({ fileId, action: 'preserved' })
        continue
      }

      try {
        await this.drive.files.update({
          fileId,
          requestBody: { trashed: true },
        })
        outcomes.push({ fileId, action: 'trashed' })
      } catch (error: unknown) {
        const status = getGoogleHttpStatus(error)
        if (status !== 403 && status !== 404) {
          console.warn(`[DriveMediaStore] Ignoring Drive trash failure for ${fileId}:`, error)
        }
        outcomes.push({ fileId, action: 'ignored' })
      }
    }

    return outcomes
  }
}

/**
 * Snapshot affected trades prior to a trade update/delete, execute the mutation, and
 * best-effort trash any Google Drive screenshots no longer referenced in the Journal.
 */
export async function executeTradeMutationWithMediaCleanup<TResult>(options: {
  repo: Pick<TradeRepository, 'list'>
  getDriveMediaClient?: () => Promise<DriveMediaClient>
  targetTradeIds: string[]
  shouldCheckMedia: boolean
  mutate: () => Promise<TResult>
  extractUpdatedTrades: (result: TResult) => Array<Pick<Trade, 'beforePictures' | 'afterPictures'>>
}): Promise<TResult> {
  let previousTrades: Trade[] = []
  if (options.shouldCheckMedia && options.getDriveMediaClient && options.targetTradeIds.length > 0) {
    try {
      const idSet = new Set(options.targetTradeIds)
      previousTrades = (await options.repo.list()).filter(t => idSet.has(t.id))
    } catch (error: unknown) {
      console.warn('[DriveMediaCleanup] Failed to snapshot pre-mutation screenshots:', error)
    }
  }

  const result = await options.mutate()

  if (previousTrades.length > 0 && options.getDriveMediaClient) {
    await cleanupRemovedScreenshotsAfterMutation({
      repo: options.repo,
      getDriveMediaClient: options.getDriveMediaClient,
      previousTrades,
      updatedTrades: options.extractUpdatedTrades(result),
    })
  }

  return result
}

/**
 * Inspect removed screenshot URLs across mutated/deleted trades and trash any Drive files
 * no longer referenced anywhere in the active Journal (best-effort, never failing mutations).
 */
export async function cleanupRemovedScreenshotsAfterMutation(options: {
  repo: Pick<TradeRepository, 'list'>
  getDriveMediaClient?: () => Promise<DriveMediaClient>
  previousTrades: Array<Pick<Trade, 'beforePictures' | 'afterPictures'>>
  updatedTrades: Array<Pick<Trade, 'beforePictures' | 'afterPictures'>>
}): Promise<TrashOutcome[]> {
  if (!options.getDriveMediaClient) return []

  const removedUrls = collectRemovedScreenshotUrls(options.previousTrades, options.updatedTrades)
  if (removedUrls.length === 0) return []

  try {
    const [remainingTrades, driveClient] = await Promise.all([
      options.repo.list(),
      options.getDriveMediaClient(),
    ])
    return await new DriveMediaStore(driveClient).trashIfUnreferenced(removedUrls, remainingTrades)
  } catch (error: unknown) {
    console.warn('[DriveMediaCleanup] Skipping trash cleanup after trade mutation:', error)
    return []
  }
}

export function isMediaDomainError(
  error: unknown
): error is InvalidMediaUploadError | MediaPayloadTooLargeError | MediaNotFoundError | MediaAccessError {
  return (
    error instanceof InvalidMediaUploadError ||
    error instanceof MediaPayloadTooLargeError ||
    error instanceof MediaNotFoundError ||
    error instanceof MediaAccessError
  )
}

export function rethrowMediaError(error: unknown, fallbackMessage: string): never {
  if (isMediaDomainError(error)) {
    throw createError({
      statusCode: error.statusCode,
      statusMessage: error.message,
    })
  }
  rethrowSessionError(error, fallbackMessage)
}
