import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  type BootstrapperSheetsClient,
  CANONICAL_MASTER_HEADERS,
  extractSpreadsheetId,
  InvalidSpreadsheetInputError,
  PopulatedSheetConflictError,
  SpreadsheetAccessError,
  SpreadsheetBootstrapper,
} from '../../../server/bootstrap/spreadsheetBootstrapper'

interface SheetStore {
  title: string
  tabs: Record<string, string[][]>
}

function createInMemorySheetsClient(initialStore?: Partial<Record<string, SheetStore>>) {
  const store: Record<string, SheetStore> = initialStore
    ? JSON.parse(JSON.stringify(initialStore))
    : {}
  let createdSeq = 0
  const calls = {
    updates: [] as Array<{ spreadsheetId: string; range: string; values: string[][] }>,
    clears: [] as Array<{ spreadsheetId: string; range: string }>,
    creates: [] as string[],
  }

  const getTabName = (range: string) => range.split('!')[0]

  const client: BootstrapperSheetsClient = {
    spreadsheets: {
      async get({ spreadsheetId }) {
        const sheet = store[spreadsheetId]
        if (!sheet) {
          throw Object.assign(new Error('Requested entity was not found.'), { code: 404 })
        }
        return {
          data: {
            properties: { title: sheet.title },
            sheets: Object.keys(sheet.tabs).map((title, idx) => ({
              properties: { title, sheetId: idx + 1 },
            })),
          },
        }
      },
      async create({ requestBody }) {
        createdSeq += 1
        const spreadsheetId = `created-sheet-${createdSeq}`
        store[spreadsheetId] = {
          title: requestBody.properties.title,
          tabs: { Sheet1: [] },
        }
        calls.creates.push(requestBody.properties.title)
        return {
          data: {
            spreadsheetId,
            properties: { title: requestBody.properties.title },
            sheets: [{ properties: { title: 'Sheet1', sheetId: 1 } }],
          },
        }
      },
      async batchUpdate({ spreadsheetId, requestBody }) {
        const sheet = store[spreadsheetId]
        if (!sheet) {
          throw Object.assign(new Error('Not found'), { code: 404 })
        }
        for (const req of requestBody.requests) {
          const title = req.addSheet?.properties.title
          if (title && !sheet.tabs[title]) {
            sheet.tabs[title] = []
          }
        }
        return {}
      },
      values: {
        async get({ spreadsheetId, range }) {
          const sheet = store[spreadsheetId]
          if (!sheet) {
            throw Object.assign(new Error('Not found'), { code: 404 })
          }
          const tab = getTabName(range)
          return {
            data: {
              values: sheet.tabs[tab] || [],
            },
          }
        },
        async clear({ spreadsheetId, range }) {
          const sheet = store[spreadsheetId]
          if (!sheet) return {}
          const tab = getTabName(range)
          sheet.tabs[tab] = []
          calls.clears.push({ spreadsheetId, range })
          return {}
        },
        async update({ spreadsheetId, range, requestBody }) {
          const sheet = store[spreadsheetId]
          if (!sheet) {
            throw Object.assign(new Error('Not found'), { code: 404 })
          }
          const tab = getTabName(range)
          sheet.tabs[tab] = requestBody.values
          calls.updates.push({ spreadsheetId, range, values: requestBody.values })
          return {}
        },
        async batchUpdate() {
          return {}
        },
        async append() {
          return {}
        },
      },
    },
  }

  return { client, store, calls }
}

describe('extractSpreadsheetId', () => {
  it('extracts spreadsheet IDs from full Google Sheets URLs and raw IDs', () => {
    expect(
      extractSpreadsheetId('https://docs.google.com/spreadsheets/d/1jK13-Hx5HtvrFue9eg4SbB8JWrnAznua6xkNB2pinEw/edit#gid=0')
    ).toBe('1jK13-Hx5HtvrFue9eg4SbB8JWrnAznua6xkNB2pinEw')

    expect(extractSpreadsheetId('docs.google.com/spreadsheets/d/abc123_DEF-456/view')).toBe('abc123_DEF-456')
    expect(
      extractSpreadsheetId('https://docs.google.com/spreadsheets/u/0/d/multiAcct_789/edit#gid=0')
    ).toBe('multiAcct_789')
    expect(extractSpreadsheetId('  custom-sheet_id-99  ')).toBe('custom-sheet_id-99')
  })

  it('rejects empty inputs and non-Spreadsheet URLs with 400 InvalidSpreadsheetInputError', () => {
    expect(() => extractSpreadsheetId('')).toThrow(InvalidSpreadsheetInputError)
    expect(() => extractSpreadsheetId('   ')).toThrow(InvalidSpreadsheetInputError)
    expect(() => extractSpreadsheetId('https://example.com/not-a-sheet')).toThrow(InvalidSpreadsheetInputError)
    expect(() => extractSpreadsheetId('https://evil.com/spreadsheets/d/spoofed-123/edit')).toThrow(
      InvalidSpreadsheetInputError
    )
    expect(() => extractSpreadsheetId('https://docs.google.com/document/d/doc-123/edit')).toThrow(
      InvalidSpreadsheetInputError
    )
    expect(() => extractSpreadsheetId('ab')).toThrow(InvalidSpreadsheetInputError)
  })
})

describe('SpreadsheetBootstrapper', () => {
  let bootstrapper: SpreadsheetBootstrapper

  beforeEach(() => {
    vi.clearAllMocks()
    bootstrapper = new SpreadsheetBootstrapper()
  })

  it('attachExisting preserves existing Master rows/headers and fills missing Chips/Settings only', async () => {
    const existingMaster = [
      ['Trade ID', 'Ticker', 'Side', 'Net PnL'],
      ['1', 'BTC/USDT', 'Long', '450'],
    ]
    const { client, store, calls } = createInMemorySheetsClient({
      'existing-1': {
        title: 'Live Funded Account',
        tabs: {
          Master: existingMaster,
        },
      },
    })

    const result = await bootstrapper.attachExisting(
      client,
      'https://docs.google.com/spreadsheets/d/existing-1/edit#gid=0'
    )

    expect(result.spreadsheetId).toBe('existing-1')
    expect(result.title).toBe('Live Funded Account')
    expect(result.createdTabs).toEqual(['Chips', 'Settings'])

    // Existing Master rows & headers must remain completely untouched
    expect(store['existing-1'].tabs.Master).toEqual(existingMaster)
    expect(calls.updates.some(u => u.range.startsWith('Master'))).toBe(false)

    // Missing Chips and Settings tabs were created and seeded
    expect(store['existing-1'].tabs.Chips[0]).toContain('Strategies')
    expect(store['existing-1'].tabs.Settings[0]).toEqual(['Key', 'Value'])
    expect(store['existing-1'].tabs.Settings.map(r => r[0])).toEqual(['Key', 'chip_layout', 'strategyChecklists'])
  })

  it('attachExisting leaves already-present Chips and Settings intact', async () => {
    const customChips = [['Strategies'], ['Custom Strat']]
    const customSettings = [['Key', 'Value'], ['chip_layout', '{"panels":[]}']]
    const { client, store, calls } = createInMemorySheetsClient({
      'existing-2': {
        title: 'Complete Journal',
        tabs: {
          Master: [['ID', 'Pair']],
          Chips: customChips,
          Settings: customSettings,
        },
      },
    })

    const result = await bootstrapper.attachExisting(client, 'existing-2')
    expect(result.createdTabs).toEqual([])
    expect(calls.updates).toHaveLength(0)
    expect(store['existing-2'].tabs.Chips).toEqual(customChips)
    expect(store['existing-2'].tabs.Settings).toEqual(customSettings)
  })

  it('maps 403 and 404 upstream Google errors on attachExisting into SpreadsheetAccessError', async () => {
    const { client } = createInMemorySheetsClient()
    await expect(bootstrapper.attachExisting(client, 'missing-sheet-1')).rejects.toMatchObject({
      name: SpreadsheetAccessError.name,
      statusCode: 404,
    })

    const forbiddenClient: BootstrapperSheetsClient = {
      ...client,
      spreadsheets: {
        ...client.spreadsheets,
        async get() {
          throw Object.assign(new Error('The caller does not have permission'), { code: 403 })
        },
      },
    }
    await expect(bootstrapper.attachExisting(forbiddenClient, 'locked-sheet-1')).rejects.toMatchObject({
      statusCode: 403,
    })
  })

  it('initializeSchema creates canonical 0-trade Master headers plus default Chips and Settings', async () => {
    const { client, store } = createInMemorySheetsClient({
      'blank-sheet': {
        title: 'Fresh Sheet',
        tabs: { Sheet1: [] },
      },
    })

    const result = await bootstrapper.initializeSchema(client, 'blank-sheet')

    expect(result.spreadsheetId).toBe('blank-sheet')
    expect(store['blank-sheet'].tabs.Master).toEqual([CANONICAL_MASTER_HEADERS])
    expect(store['blank-sheet'].tabs.Master).toHaveLength(1) // Header only, 0 trades
    expect(CANONICAL_MASTER_HEADERS).toContain('ID')
    expect(CANONICAL_MASTER_HEADERS).toContain('Before Picture')
    expect(CANONICAL_MASTER_HEADERS).toContain('After Picture')
    expect(CANONICAL_MASTER_HEADERS).toContain('Strategies')
    expect(store['blank-sheet'].tabs.Chips[0]).toContain('Strategies')
    expect(store['blank-sheet'].tabs.Settings.map(r => r[0])).toEqual(['Key', 'chip_layout', 'strategyChecklists'])
  })

  it('initializeSchema rejects populated Master sheets with 409 unless forceOverwrite is true', async () => {
    const { client, store } = createInMemorySheetsClient({
      'populated-sheet': {
        title: 'Populated Journal',
        tabs: {
          Master: [
            ['ID', 'Pair'],
            ['1', 'EURUSD'],
          ],
        },
      },
    })

    await expect(bootstrapper.initializeSchema(client, 'populated-sheet')).rejects.toBeInstanceOf(
      PopulatedSheetConflictError
    )
    await expect(bootstrapper.initializeSchema(client, 'populated-sheet')).rejects.toMatchObject({
      statusCode: 409,
    })
    // Original trade preserved on 409 refusal
    expect(store['populated-sheet'].tabs.Master).toHaveLength(2)

    await bootstrapper.initializeSchema(client, 'populated-sheet', { forceOverwrite: true })
    expect(store['populated-sheet'].tabs.Master).toEqual([CANONICAL_MASTER_HEADERS])
  })

  it('initializeSchema allows initializing a sheet that only has a Master header row (0 trade rows)', async () => {
    const { client, store } = createInMemorySheetsClient({
      'header-only': {
        title: 'Header Only',
        tabs: {
          Master: [['ID', 'Pair'], ['', '']],
        },
      },
    })

    await bootstrapper.initializeSchema(client, 'header-only')
    expect(store['header-only'].tabs.Master).toEqual([CANONICAL_MASTER_HEADERS])
  })

  it('createJournal creates a new spreadsheet and initializes canonical 0-trade schema', async () => {
    const { client, store, calls } = createInMemorySheetsClient()

    await expect(bootstrapper.createJournal(client, '   ')).rejects.toMatchObject({ statusCode: 400 })

    const created = await bootstrapper.createJournal(client, 'My 2026 Futures Journal')
    expect(created.spreadsheetId).toBe('created-sheet-1')
    expect(created.title).toBe('My 2026 Futures Journal')
    expect(calls.creates).toEqual(['My 2026 Futures Journal'])
    expect(store['created-sheet-1'].tabs.Master).toEqual([CANONICAL_MASTER_HEADERS])
    expect(store['created-sheet-1'].tabs.Chips[0]).toContain('Strategies')
  })

  it('seedDemoData populates sample trades with ADR-0001 newline images and Settings panels using categories', async () => {
    const { client, store } = createInMemorySheetsClient({
      'demo-sheet': {
        title: 'Demo Sheet',
        tabs: { Sheet1: [] },
      },
    })

    const seeded = await bootstrapper.seedDemoData(client, 'demo-sheet')
    expect(seeded.seededTradesCount).toBeGreaterThan(0)
    expect(store['demo-sheet'].tabs.Master[0]).toEqual(CANONICAL_MASTER_HEADERS)
    expect(store['demo-sheet'].tabs.Master.length).toBeGreaterThan(1)

    // Verify seeded Settings layout uses canonical `categories` arrays instead of `chip_ids`
    const layoutRow = store['demo-sheet'].tabs.Settings.find(row => row[0] === 'chip_layout')
    const parsedLayout = JSON.parse(layoutRow?.[1] || '{}') as { panels: Array<{ categories?: string[]; chip_ids?: string[] }> }
    expect(parsedLayout.panels.length).toBeGreaterThan(0)
    for (const panel of parsedLayout.panels) {
      expect(Array.isArray(panel.categories)).toBe(true)
      expect(panel.chip_ids).toBeUndefined()
    }

    // Verify seeded image cells follow ADR-0001 newline format (never JSON arrays)
    const beforeColIdx = CANONICAL_MASTER_HEADERS.indexOf('Before Picture')
    const afterColIdx = CANONICAL_MASTER_HEADERS.indexOf('After Picture')
    const imageCells = store['demo-sheet'].tabs.Master
      .slice(1)
      .flatMap(row => [row[beforeColIdx], row[afterColIdx]])
      .filter(Boolean)
    for (const cell of imageCells) {
      expect(cell.startsWith('[')).toBe(false)
    }
  })

  it('maps upstream 403 errors on initializeSchema and createJournal into SpreadsheetAccessError', async () => {
    const { client } = createInMemorySheetsClient()
    const forbiddenClient: BootstrapperSheetsClient = {
      ...client,
      spreadsheets: {
        ...client.spreadsheets,
        async get() {
          throw Object.assign(new Error('Forbidden'), { code: 403 })
        },
        async create() {
          throw Object.assign(new Error('Drive Disabled'), { code: 403 })
        },
      },
    }

    await expect(bootstrapper.initializeSchema(forbiddenClient, 'sheet-1')).rejects.toMatchObject({
      statusCode: 403,
    })
    await expect(bootstrapper.createJournal(forbiddenClient, 'New Sheet')).rejects.toMatchObject({
      statusCode: 403,
    })
  })
})
