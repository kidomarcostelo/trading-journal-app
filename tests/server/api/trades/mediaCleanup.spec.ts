import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getQuery, readBody } from 'h3'
import { createTradeRepository } from '../../../../server/repositories/tradeRepository'
import { InMemoryTradeAdapter } from '../../../../server/repositories/inMemoryTradeAdapter'
import * as repoContext from '../../../../server/repositories/tradeRepositoryContext'
import putHandler from '../../../../server/api/trades/index.put'
import batchPutHandler from '../../../../server/api/trades/batch.put'
import deleteHandler from '../../../../server/api/trades/index.delete'
import type { DriveMediaClient } from '../../../../server/media/driveMediaStore'

vi.mock('h3', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    defineEventHandler: (fn: any) => fn,
    readBody: vi.fn(),
    getQuery: vi.fn(),
  }
})

vi.mock('../../../../server/repositories/tradeRepositoryContext', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    resolveTradeRepository: vi.fn(),
  }
})

function createMockDriveForCleanup(options: { failIds?: Record<string, number> } = {}) {
  const trashedIds: string[] = []
  const drive: DriveMediaClient = {
    files: {
      async list() {
        return { data: { files: [] } }
      },
      async create() {
        return { data: { id: 'x' } }
      },
      async get() {
        return { data: {} }
      },
      async update({ fileId, requestBody }) {
        const failStatus = options.failIds?.[fileId]
        if (failStatus) {
          throw Object.assign(new Error(`Drive error ${failStatus}`), { code: failStatus })
        }
        if (requestBody.trashed) {
          trashedIds.push(fileId)
        }
        return { data: { id: fileId, trashed: true } }
      },
    },
  }
  return { drive, trashedIds }
}

describe('Trade mutation unreferenced Drive screenshot cleanup', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('PUT /api/trades trashes removed unreferenced Drive files while preserving files referenced by another trade', async () => {
    const adapter = new InMemoryTradeAdapter()
    const repo = createTradeRepository(adapter)
    await repo.create({
      id: '1',
      pair: 'BTC/USD',
      direction: 'Long',
      beforePictures: [
        'https://drive.google.com/file/d/orphan-put-1/view',
        'https://drive.google.com/file/d/shared-put-1/view',
      ],
    })
    await repo.create({
      id: '2',
      pair: 'ETH/USD',
      direction: 'Short',
      afterPictures: ['https://drive.google.com/open?id=shared-put-1'],
    })

    const { drive, trashedIds } = createMockDriveForCleanup()
    vi.mocked(repoContext.resolveTradeRepository).mockResolvedValue({
      repo,
      isDemoOrGuest: false,
      getDriveMediaClient: async () => drive,
    })

    vi.mocked(readBody).mockResolvedValue({
      id: '1',
      beforePictures: [],
    })

    const res = await putHandler({} as any)
    expect(res.success).toBe(true)
    expect(res.trade.beforePictures).toEqual([])
    expect(trashedIds).toEqual(['orphan-put-1'])
  })

  it('PUT /api/trades/batch trashes removed unreferenced Drive screenshots across batch updates', async () => {
    const adapter = new InMemoryTradeAdapter()
    const repo = createTradeRepository(adapter)
    await repo.create({
      id: '1',
      pair: 'BTC/USD',
      direction: 'Long',
      afterPictures: ['https://drive.google.com/file/d/batch-orphan-1/view'],
    })

    const { drive, trashedIds } = createMockDriveForCleanup()
    vi.mocked(repoContext.resolveTradeRepository).mockResolvedValue({
      repo,
      isDemoOrGuest: false,
      getDriveMediaClient: async () => drive,
    })

    vi.mocked(readBody).mockResolvedValue([{ id: '1', afterPictures: [] }])

    const res = await batchPutHandler({} as any)
    expect(res.success).toBe(true)
    expect(trashedIds).toEqual(['batch-orphan-1'])
  })

  it('DELETE /api/trades trashes unreferenced screenshots and succeeds even when Drive returns 403/404 or URL is external', async () => {
    const adapter = new InMemoryTradeAdapter()
    const repo = createTradeRepository(adapter)
    await repo.create({
      id: '1',
      pair: 'SOL/USD',
      direction: 'Long',
      beforePictures: [
        'https://drive.google.com/file/d/delete-orphan-1/view',
        'https://drive.google.com/file/d/non-owned-403/view',
        'https://cdn.example.com/external-chart.png',
      ],
      afterPictures: ['https://drive.google.com/file/d/kept-by-trade-2/view'],
    })
    await repo.create({
      id: '2',
      pair: 'ADA/USD',
      direction: 'Long',
      beforePictures: ['https://drive.google.com/file/d/kept-by-trade-2/view'],
    })

    const { drive, trashedIds } = createMockDriveForCleanup({
      failIds: { 'non-owned-403': 403 },
    })
    vi.mocked(repoContext.resolveTradeRepository).mockResolvedValue({
      repo,
      isDemoOrGuest: false,
      getDriveMediaClient: async () => drive,
    })

    vi.mocked(getQuery).mockReturnValue({ id: '1' })
    const res = await deleteHandler({} as any)

    expect(res).toEqual({ success: true })
    expect(trashedIds).toEqual(['delete-orphan-1'])
  })
})
