import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createTradeRepository } from '~/server/repositories/tradeRepository'
import { GoogleSheetsTradeAdapter, type SheetsClient } from '~/server/repositories/googleSheetsTradeAdapter'
import { TradeNotFoundError } from '~/server/repositories/tradeSchema'

function parseA1Range(range: string): { sheet: string; startRow: number; endRow?: number; startCol: number; endCol?: number } {
  const [sheetPart, cellPart] = range.split('!')
  const sheet = sheetPart.replace(/^'|'$/g, '')
  if (!cellPart) return { sheet, startRow: 1, startCol: 0 }

  const [from, to] = cellPart.split(':')
  const colToIndex = (letters: string) =>
    letters.split('').reduce((acc, ch) => acc * 26 + (ch.charCodeAt(0) - 64), 0) - 1

  const fromMatch = from.match(/^([A-Z]+)?(\d+)?$/)
  const toMatch = to?.match(/^([A-Z]+)?(\d+)?$/)

  const startCol = fromMatch?.[1] ? colToIndex(fromMatch[1]) : 0
  const startRow = fromMatch?.[2] ? Number(fromMatch[2]) : 1
  const endCol = toMatch?.[1] ? colToIndex(toMatch[1]) : fromMatch?.[1] ? startCol : undefined
  const endRow = toMatch?.[2] ? Number(toMatch[2]) : fromMatch?.[2] ? startRow : undefined

  return { sheet, startRow, endRow, startCol, endCol }
}

function createFakeSheetsClient(initialSheets: Record<string, string[][]>): SheetsClient & { sheets: Record<string, string[][]> } {
  const sheets: Record<string, string[][]> = {}
  for (const [name, rows] of Object.entries(initialSheets)) {
    sheets[name] = rows.map(r => [...r])
  }

  const readRange = (range: string, majorDimension?: string): string[][] => {
    const { sheet, startRow, endRow, startCol, endCol } = parseA1Range(range)
    const grid = sheets[sheet] || []
    const lastRow = endRow ?? grid.length
    const slicedRows: string[][] = []

    for (let r = startRow - 1; r < lastRow; r++) {
      const row = grid[r] || []
      const lastCol = endCol !== undefined ? endCol + 1 : row.length
      const sliced = row.slice(startCol, lastCol)
      while (sliced.length > 0 && sliced[sliced.length - 1] === '') {
        sliced.pop()
      }
      slicedRows.push(sliced)
    }

    if (majorDimension === 'COLUMNS') {
      const width = Math.max(0, ...slicedRows.map(r => r.length))
      const cols: string[][] = []
      for (let c = 0; c < width; c++) {
        cols.push(slicedRows.map(r => r[c] ?? ''))
      }
      return cols
    }

    return slicedRows
  }

  const writeRange = (range: string, values: string[][]) => {
    const { sheet, startRow, startCol } = parseA1Range(range)
    if (!sheets[sheet]) sheets[sheet] = []
    const grid = sheets[sheet]
    for (let r = 0; r < values.length; r++) {
      const targetRow = startRow - 1 + r
      while (grid.length <= targetRow) grid.push([])
      for (let c = 0; c < values[r].length; c++) {
        const targetCol = startCol + c
        while (grid[targetRow].length <= targetCol) grid[targetRow].push('')
        grid[targetRow][targetCol] = values[r][c]
      }
    }
  }

  return {
    sheets,
    spreadsheets: {
      get: async () => ({
        data: {
          sheets: Object.keys(sheets).map((title, idx) => ({ properties: { title, sheetId: idx } })),
        },
      }),
      batchUpdate: async ({ requestBody }: any) => {
        for (const req of requestBody.requests || []) {
          if (req.deleteDimension) {
            const { sheetId, startIndex, endIndex } = req.deleteDimension.range
            const title = Object.keys(sheets)[sheetId]
            if (title) {
              sheets[title].splice(startIndex, endIndex - startIndex)
            }
          }
        }
        return { data: {} }
      },
      values: {
        get: async ({ range, majorDimension }: any) => ({
          data: { values: readRange(range, majorDimension) },
        }),
        update: async ({ range, requestBody }: any) => {
          writeRange(range, requestBody.values || [])
          return { data: {} }
        },
        batchUpdate: async ({ requestBody }: any) => {
          for (const item of requestBody.data || []) {
            writeRange(item.range, item.values || [])
          }
          return { data: {} }
        },
        append: async ({ range, requestBody }: any) => {
          const { sheet } = parseA1Range(range)
          if (!sheets[sheet]) sheets[sheet] = []
          for (const row of requestBody.values || []) {
            sheets[sheet].push([...row])
          }
          return { data: {} }
        },
      },
    },
  }
}

describe('GoogleSheetsTradeAdapter', () => {
  it('normalizes legacy headers, dates, numeric values, images, tags, and customFields on list', async () => {
    const client = createFakeSheetsClient({
      Master: [
        [
          'ID',
          'Created At',
          'Date Created',
          'Exit Date',
          'Pair',
          'Action',
          'Status',
          'Net PNL',
          'Before Image',
          'After Picture',
          'Notes',
          'Mental Category',
          'Mental Game Category',
          'Strategies',
          'Setups',
          'Broker Fee',
        ],
        [
          '42',
          '46072.5',
          '46072',
          '02/25/2026',
          'BTC/USD',
          'Long',
          'Closed',
          '$1,250.50',
          '=IMAGE("https://img.example.com/before.png")',
          'https://img.example.com/after1.png\nhttps://img.example.com/after2.png',
          'Held full target',
          'C',
          'A Game',
          '["Breakout, High Volume","Pullback"]',
          'Flag Break, Retest',
          '4.50',
        ],
      ],
      Chips: [
        ['Strategies', 'Setups'],
        ['Breakout, High Volume', 'Flag Break'],
        ['Pullback', 'Retest'],
      ],
    })

    const adapter = new GoogleSheetsTradeAdapter({
      client,
      spreadsheetId: 'sheet-123',
      writable: true,
    })
    const repo = createTradeRepository(adapter)

    const trades = await repo.list()

    expect(trades).toEqual([
      {
        id: '42',
        createdAt: '2026-02-19T12:00:00.000Z',
        date: '2026-02-19',
        exitDate: '2026-02-25',
        pair: 'BTC/USD',
        direction: 'Long',
        status: 'Closed',
        pnl: 1250.5,
        beforePictures: ['https://img.example.com/before.png'],
        afterPictures: ['https://img.example.com/after1.png', 'https://img.example.com/after2.png'],
        duringJournal: 'Held full target',
        mentalCategory: 'A Game',
        checklistRulesChecked: [],
        mentalGame: [],
        tacticalSkill: [],
        tags: {
          Strategies: ['Breakout, High Volume', 'Pullback'],
          Setups: ['Flag Break', 'Retest'],
        },
        customFields: {
          'Broker Fee': '4.50',
        },
      },
    ])
  })

  it('self-heals blank ID cells on writable sheets on read without overwriting populated IDs', async () => {
    const client = createFakeSheetsClient({
      Master: [
        ['ID', 'Pair', 'Status'],
        ['5', 'BTC/USD', 'Open'],
        ['', 'ETH/USD', 'Closed'],
        ['', 'SOL/USD', 'Open'],
      ],
    })

    const adapter = new GoogleSheetsTradeAdapter({
      client,
      spreadsheetId: 'sheet-123',
      writable: true,
    })
    const repo = createTradeRepository(adapter)

    const trades = await repo.list()

    expect(trades.map(t => t.id)).toEqual(['5', '6', '7'])
    // Verify the persistent IDs were actually written back to Master
    expect(client.sheets.Master[2][0]).toBe('6')
    expect(client.sheets.Master[3][0]).toBe('7')
  })

  it('assigns deterministic in-memory fallback IDs on read-only sheets without writing back', async () => {
    const client = createFakeSheetsClient({
      Master: [
        ['ID', 'Pair', 'Status'],
        ['', 'BTC/USD', 'Open'],
        ['2', 'ETH/USD', 'Closed'],
      ],
    })

    const adapter = new GoogleSheetsTradeAdapter({
      client,
      spreadsheetId: 'demo-sheet',
      writable: false,
    })
    const repo = createTradeRepository(adapter)

    const trades = await repo.list()

    expect(trades.map(t => t.id)).toEqual(['row-0', '2'])
    // Ensure Master was NOT modified
    expect(client.sheets.Master[1][0]).toBe('')
  })

  describe('mutations (create, update, updateMany, delete)', () => {
    beforeEach(() => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-03-10T14:30:00.000Z'))
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('creates into existing alias columns, appends only canonical/configured headers, and encodes arrays per ADR-0001', async () => {
      const client = createFakeSheetsClient({
        Master: [
          ['ID', 'Created At', 'Date Created', 'Pair', 'Action', 'Net PNL'],
          ['10', '2026-03-01T08:00:00.000Z', '03/01/2026', 'ETH/USD', 'Short', '-100'],
        ],
        Chips: [
          ['Strategies', 'Setups'],
          ['Breakout, High Volume', 'Flag Break'],
        ],
      })

      const adapter = new GoogleSheetsTradeAdapter({ client, spreadsheetId: 'sheet-123' })
      const repo = createTradeRepository(adapter)

      const created = await repo.create({
        pair: 'BTC/USD',
        direction: 'Long',
        pnl: 420,
        beforePictures: ['https://drive.google.com/file/d/abc/view', 'https://img.example.com/2.png'],
        tags: {
          Strategies: ['Breakout, High Volume', 'Pullback'],
          UnconfiguredCategory: ['ShouldNotExpand'],
        },
        isChecklistValid: true,
        unknownKey: 'should-not-create-column',
      } as any)

      expect(created.id).toBe('11')
      expect(created.date).toBe('2026-03-10')
      expect(created.beforePictures).toEqual([
        'https://drive.google.com/file/d/abc/view',
        'https://img.example.com/2.png',
      ])
      expect(created.tags).toEqual({ Strategies: ['Breakout, High Volume', 'Pullback'] })

      // Existing alias headers preserved, no duplicate Direction/PnL/Date, no transient/unconfigured columns added
      const headers = client.sheets.Master[0]
      expect(headers).toEqual([
        'ID',
        'Created At',
        'Date Created',
        'Pair',
        'Action',
        'Net PNL',
        'Before Picture',
        'Strategies',
      ])

      // Verify raw sheet cell formatting on row 3 (index 2)
      const rawRow = client.sheets.Master[2]
      expect(rawRow[0]).toBe('11')
      expect(rawRow[1]).toBe('2026-03-10T14:30:00.000Z')
      expect(rawRow[2]).toBe('03/10/2026')
      expect(rawRow[3]).toBe('BTC/USD')
      expect(rawRow[4]).toBe('Long')
      expect(rawRow[5]).toBe('420')
      expect(rawRow[6]).toBe('https://drive.google.com/file/d/abc/view\nhttps://img.example.com/2.png')
      expect(rawRow[7]).toBe('["Breakout, High Volume","Pullback"]')
    })

    it('updates partially without wiping omitted fields or customFields and batch-updates multiple trades', async () => {
      const client = createFakeSheetsClient({
        Master: [
          ['ID', 'Created At', 'Date', 'Pair', 'Action', 'Status', 'PnL', 'Exit Date', 'Strategies', 'Broker Note'],
          ['1', '2026-03-01T08:00:00.000Z', '03/01/2026', 'NVDA', 'Long', 'Open', '', '', '["Breakout"]', 'Keep 1'],
          ['2', '2026-03-02T08:00:00.000Z', '03/02/2026', 'TSLA', 'Short', 'Open', '', '', '["Pullback"]', 'Keep 2'],
        ],
        Chips: [['Strategies']],
      })

      const adapter = new GoogleSheetsTradeAdapter({ client, spreadsheetId: 'sheet-123' })
      const repo = createTradeRepository(adapter)

      const updatedSingle = await repo.update('1', {
        status: 'Closed',
        exitDate: '2026-03-05',
        pnl: 500,
        isChecklistValid: false,
      } as any)

      expect(updatedSingle).toMatchObject({
        id: '1',
        pair: 'NVDA',
        direction: 'Long',
        status: 'Closed',
        exitDate: '2026-03-05',
        pnl: 500,
        tags: { Strategies: ['Breakout'] },
        customFields: { 'Broker Note': 'Keep 1' },
      })
      expect(client.sheets.Master[0]).not.toContain('isChecklistValid')

      const batchResults = await repo.updateMany([
        { id: '1', mae: 1.5 },
        { id: '2', status: 'Closed', pnl: -120 },
      ])
      expect(batchResults).toHaveLength(2)
      expect(batchResults[0]).toMatchObject({ id: '1', pair: 'NVDA', mae: 1.5, pnl: 500 })
      expect(batchResults[1]).toMatchObject({ id: '2', pair: 'TSLA', status: 'Closed', pnl: -120 })
    })

    it('deletes by persistent ID and throws TradeNotFoundError for missing or volatile IDs', async () => {
      const client = createFakeSheetsClient({
        Master: [
          ['ID', 'Pair', 'Status'],
          ['10', 'BTC/USD', 'Open'],
          ['20', 'ETH/USD', 'Closed'],
        ],
      })

      const adapter = new GoogleSheetsTradeAdapter({ client, spreadsheetId: 'sheet-123' })
      const repo = createTradeRepository(adapter)

      await expect(repo.update('row-0', { status: 'Closed' })).rejects.toThrow(TradeNotFoundError)
      await expect(repo.delete('999')).rejects.toThrow(TradeNotFoundError)

      await repo.delete('10')
      const remaining = await repo.list()
      expect(remaining.map(t => t.id)).toEqual(['20'])
    })

    it('deletes the exact row even when earlier rows have blank ID cells and prefers canonical ID over Trade ID', async () => {
      const client = createFakeSheetsClient({
        Master: [
          ['Trade ID', 'ID', 'Pair'],
          ['legacy-1', '', 'EMPTY-ID-ROW'],
          ['legacy-2', ' 42 ', 'TARGET-TO-DELETE'],
          ['legacy-3', '43', 'KEEP-ME'],
        ],
      })

      const adapter = new GoogleSheetsTradeAdapter({ client, spreadsheetId: 'sheet-123' })
      const repo = createTradeRepository(adapter)

      await repo.delete('42')

      expect(client.sheets.Master.map(r => r[2])).toEqual(['Pair', 'EMPTY-ID-ROW', 'KEEP-ME'])
    })

    it('falls back to legacy image/array aliases when higher-ranked columns are blank and supports clearing fields via null', async () => {
      const client = createFakeSheetsClient({
        Master: [
          ['ID', 'Before Picture', 'Before Image', 'Mental Game', 'Tactical Skill', 'PnL', 'Exit Date'],
          [
            ' 7 ',
            '',
            'https://res.cloudinary.com/demo/image/upload/w_400,h_300/chart.png',
            '["Calm, Focused", "Patient"]',
            '["Breakout, Pullback"]',
            '250',
            '03/05/2026',
          ],
        ],
      })

      const adapter = new GoogleSheetsTradeAdapter({ client, spreadsheetId: 'sheet-123' })
      const repo = createTradeRepository(adapter)

      const listed = await repo.list()
      expect(listed[0].id).toBe('7')
      expect(listed[0].beforePictures).toEqual(['https://res.cloudinary.com/demo/image/upload/w_400,h_300/chart.png'])
      expect(listed[0].mentalGame).toEqual(['Calm, Focused', 'Patient'])
      expect(listed[0].tacticalSkill).toEqual(['Breakout, Pullback'])

      const cleared = await repo.update('7', { pnl: null, exitDate: null })
      expect(cleared.pnl).toBeUndefined()
      expect(cleared.exitDate).toBeUndefined()
      expect(client.sheets.Master[1][5]).toBe('')
      expect(client.sheets.Master[1][6]).toBe('')
    })

    it('rejects mutations when writable is false, rejects duplicate IDs on create, and rethrows non-400 Chips read errors', async () => {
      const client = createFakeSheetsClient({
        Master: [
          ['ID', 'Pair'],
          ['1', 'BTC/USD'],
        ],
      })

      const readOnlyRepo = createTradeRepository(
        new GoogleSheetsTradeAdapter({ client, spreadsheetId: 'sheet-123', writable: false })
      )
      await expect(readOnlyRepo.create({ pair: 'ETH/USD' })).rejects.toThrow()
      await expect(readOnlyRepo.update('1', { pair: 'ETH/USD' })).rejects.toThrow()
      await expect(readOnlyRepo.delete('1')).rejects.toThrow()

      const writableRepo = createTradeRepository(
        new GoogleSheetsTradeAdapter({ client, spreadsheetId: 'sheet-123', writable: true })
      )
      await expect(writableRepo.create({ id: '1', pair: 'SOL/USD' })).rejects.toMatchObject({ statusCode: 409 })

      const failingClient = createFakeSheetsClient({
        Master: [['ID', 'Pair'], ['1', 'BTC/USD']],
      })
      failingClient.spreadsheets.values.get = async ({ range }: any) => {
        if (range.startsWith('Chips!')) {
          const err = new Error('Permission denied') as Error & { code?: number }
          err.code = 403
          throw err
        }
        return { data: { values: failingClient.sheets.Master } }
      }
      const failingRepo = createTradeRepository(
        new GoogleSheetsTradeAdapter({ client: failingClient, spreadsheetId: 'sheet-123' })
      )
      await expect(failingRepo.list()).rejects.toThrow('Permission denied')
    })
  })
})
