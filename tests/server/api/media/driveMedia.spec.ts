import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getRouterParam, readMultipartFormData, setResponseHeader } from 'h3'
import * as sessionContextMod from '../../../../server/session/sessionContext'
import uploadHandler from '../../../../server/api/media/drive/index.post'
import proxyHandler from '../../../../server/api/media/drive/[fileId].get'
import { MAX_SCREENSHOT_BYTES, type DriveMediaClient } from '../../../../server/media/driveMediaStore'

vi.mock('h3', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    defineEventHandler: (fn: any) => fn,
    readMultipartFormData: vi.fn(),
    getRouterParam: vi.fn(),
    setResponseHeader: vi.fn(),
  }
})

vi.mock('../../../../server/session/sessionContext', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    resolveSessionContext: vi.fn(),
  }
})

function createFakeDrive(initialBytes = Buffer.from('png-bytes')) {
  const createdFiles: unknown[] = []
  const driveClient: DriveMediaClient = {
    files: {
      async list({ q }) {
        if (q?.includes("name = 'Trading Journal'")) {
          return { data: { files: [{ id: 'folder-root', name: 'Trading Journal' }] } }
        }
        return { data: { files: [{ id: 'folder-shots', name: 'Screenshots' }] } }
      },
      async create(params) {
        createdFiles.push(params)
        return { data: { id: 'uploaded-drive-1', name: params.requestBody.name, mimeType: params.media?.mimeType } }
      },
      async get(params) {
        if (params.fileId === 'missing-id') {
          throw Object.assign(new Error('Not found'), { code: 404 })
        }
        if (params.fileId === 'forbidden-id') {
          throw Object.assign(new Error('Forbidden'), { code: 403 })
        }
        if (params.fileId === 'expired-id') {
          throw Object.assign(new Error('Unauthorized'), { code: 401 })
        }
        if (params.alt === 'media') {
          return { data: Uint8Array.from(initialBytes).buffer }
        }
        if (params.fileId === 'svg-xss-id') {
          return { data: { id: params.fileId, name: 'xss.svg', mimeType: 'image/svg+xml', size: '12', trashed: false } }
        }
        if (params.fileId === 'huge-proxy-id') {
          return { data: { id: params.fileId, name: 'huge.png', mimeType: 'image/png', size: String(MAX_SCREENSHOT_BYTES + 5), trashed: false } }
        }
        return { data: { id: params.fileId, name: 'setup.png', mimeType: 'image/png', size: String(initialBytes.byteLength), trashed: false } }
      },
      async update() {
        return { data: {} }
      },
    },
  }
  return { driveClient, createdFiles }
}

function mockUserContext(driveClient: DriveMediaClient, overrides: Partial<sessionContextMod.SessionContext> = {}) {
  vi.mocked(sessionContextMod.resolveSessionContext).mockResolvedValue({
    mode: 'user',
    user: { email: 'trader@gmail.com', isGuest: false },
    activeSpreadsheetId: 'sheet-1',
    canPersist: true,
    canUploadMedia: true,
    needsReauth: false,
    toClientContext: vi.fn(),
    getGoogleAuthClient: vi.fn(),
    getGoogleSheetsClient: vi.fn(),
    getGoogleDriveClient: async () => driveClient,
    getJournalManifestStore: vi.fn(),
    resolveActiveSpreadsheetId: async () => 'sheet-1',
    setActiveSpreadsheetId: vi.fn(),
    ...overrides,
  })
}

describe('Drive media upload & proxy API endpoints', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('POST /api/media/drive rejects guest and demo sessions with 403', async () => {
    const { driveClient } = createFakeDrive()
    mockUserContext(driveClient, {
      mode: 'guest',
      canPersist: false,
      canUploadMedia: false,
    })

    await expect(uploadHandler({} as any)).rejects.toMatchObject({ statusCode: 403 })
  })

  it('POST /api/media/drive validates missing file (400), bad MIME (400), and >10MB payload (413)', async () => {
    const { driveClient } = createFakeDrive()
    mockUserContext(driveClient)

    vi.mocked(readMultipartFormData).mockResolvedValueOnce([])
    await expect(uploadHandler({} as any)).rejects.toMatchObject({ statusCode: 400 })

    vi.mocked(readMultipartFormData).mockResolvedValueOnce([
      { name: 'file', filename: 'vector.svg', type: 'image/svg+xml', data: Buffer.from('<svg/>') },
    ])
    await expect(uploadHandler({} as any)).rejects.toMatchObject({ statusCode: 400 })

    vi.mocked(readMultipartFormData).mockResolvedValueOnce([
      { name: 'file', filename: 'huge.png', type: 'image/png', data: Buffer.alloc(MAX_SCREENSHOT_BYTES + 1) },
    ])
    await expect(uploadHandler({} as any)).rejects.toMatchObject({ statusCode: 413 })
  })

  it('POST /api/media/drive uploads private screenshot into Screenshots folder and returns URLs', async () => {
    const { driveClient, createdFiles } = createFakeDrive()
    mockUserContext(driveClient)

    vi.mocked(readMultipartFormData).mockResolvedValueOnce([
      { name: 'file', filename: 'btcusd.png', type: 'image/png', data: Buffer.from([1, 2, 3, 4]) },
      { name: 'tradeId', data: Buffer.from('trade-42') },
      { name: 'kind', data: Buffer.from('after') },
    ])

    const result = await uploadHandler({} as any)
    expect(result).toEqual({
      fileId: 'uploaded-drive-1',
      driveUrl: 'https://drive.google.com/file/d/uploaded-drive-1/view',
      proxyUrl: '/api/media/drive/uploaded-drive-1',
      mimeType: 'image/png',
    })
    expect(createdFiles).toHaveLength(1)
  })

  it('GET /api/media/drive/:fileId streams file bytes with Content-Type, private Cache-Control, and CSP sandbox', async () => {
    const expectedBytes = Buffer.from('binary-png-payload')
    const { driveClient } = createFakeDrive(expectedBytes)
    mockUserContext(driveClient)

    vi.mocked(getRouterParam).mockReturnValueOnce('drive-img-1')
    const event = {} as any
    const body = await proxyHandler(event)

    expect(setResponseHeader).toHaveBeenCalledWith(event, 'Content-Type', 'image/png')
    expect(setResponseHeader).toHaveBeenCalledWith(event, 'Cache-Control', 'private, max-age=3600')
    expect(setResponseHeader).toHaveBeenCalledWith(event, 'Content-Security-Policy', "default-src 'none'; sandbox")
    expect(Buffer.isBuffer(body)).toBe(true)
    expect((body as Buffer).equals(expectedBytes)).toBe(true)
  })

  it('GET /api/media/drive/:fileId neutralizes unsafe MIME types (SVG/HTML), enforces 10MB limit, and maps 401/403/404', async () => {
    const { driveClient } = createFakeDrive()
    mockUserContext(driveClient)

    const svgEvent = {} as any
    vi.mocked(getRouterParam).mockReturnValueOnce('svg-xss-id')
    await proxyHandler(svgEvent)
    expect(setResponseHeader).toHaveBeenCalledWith(svgEvent, 'Content-Type', 'application/octet-stream')
    expect(setResponseHeader).toHaveBeenCalledWith(svgEvent, 'Content-Disposition', 'attachment; filename="download"')

    vi.mocked(getRouterParam).mockReturnValueOnce('huge-proxy-id')
    await expect(proxyHandler({} as any)).rejects.toMatchObject({ statusCode: 413 })

    vi.mocked(getRouterParam).mockReturnValueOnce('expired-id')
    await expect(proxyHandler({} as any)).rejects.toMatchObject({ statusCode: 401 })

    vi.mocked(getRouterParam).mockReturnValueOnce('forbidden-id')
    await expect(proxyHandler({} as any)).rejects.toMatchObject({ statusCode: 403 })

    vi.mocked(getRouterParam).mockReturnValueOnce('missing-id')
    await expect(proxyHandler({} as any)).rejects.toMatchObject({ statusCode: 404 })

    mockUserContext(driveClient, { mode: 'demo', canPersist: false, canUploadMedia: false })
    vi.mocked(getRouterParam).mockReturnValueOnce('drive-img-1')
    await expect(proxyHandler({} as any)).rejects.toMatchObject({ statusCode: 403 })
  })
})
