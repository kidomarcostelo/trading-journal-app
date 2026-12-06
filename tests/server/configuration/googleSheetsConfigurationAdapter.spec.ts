import { describe, it, expect, vi } from 'vitest'
import { GoogleSheetsConfigurationAdapter } from '../../../server/configuration/googleSheetsConfigurationAdapter'
import type { SheetsClient } from '../../../server/repositories/googleSheetsTradeAdapter'
import { createJournalConfigurationStore } from '../../../utils/journalConfiguration'

function createFakeSheetsClient(initialTabs: Record<string, unknown[][]> = {}) {
  const tabs: Record<string, unknown[][]> = structuredClone(initialTabs)

  const client: SheetsClient = {
    spreadsheets: {
      async get() {
        return {
          data: {
            properties: { title: 'Test Journal' },
            sheets: Object.keys(tabs).map((title, idx) => ({
              properties: { title, sheetId: idx + 1 },
            })),
          },
        }
      },
      async batchUpdate({ requestBody }) {
        for (const req of requestBody.requests) {
          if (req.addSheet?.properties.title && !tabs[req.addSheet.properties.title]) {
            tabs[req.addSheet.properties.title] = []
          }
        }
        return {}
      },
      values: {
        async get({ range, majorDimension }) {
          const tab = range.split('!')[0]
          if (!(tab in tabs)) {
            throw Object.assign(new Error(`Unable to parse range: ${range}`), { code: 400 })
          }
          const rows = tabs[tab]
          if (majorDimension === 'COLUMNS') {
            const colCount = rows.reduce((max, row) => Math.max(max, row.length), 0)
            const columns: unknown[][] = Array.from({ length: colCount }, (_, colIdx) =>
              rows.map(row => row[colIdx] ?? '')
            )
            return { data: { values: columns } }
          }
          return { data: { values: rows } }
        },
        async clear({ range }) {
          const tab = range.split('!')[0]
          tabs[tab] = []
          return {}
        },
        async update({ range, requestBody }) {
          const tab = range.split('!')[0]
          const values = requestBody.values || []
          if (requestBody.majorDimension === 'COLUMNS') {
            const maxRows = values.reduce((max, col) => Math.max(max, col.length), 0)
            const rows: string[][] = Array.from({ length: maxRows }, (_, r) =>
              values.map(col => col[r] ?? '')
            )
            tabs[tab] = rows
          } else if (tab === 'Settings' && range.startsWith('Settings!B')) {
            const rowNum = Number(range.replace('Settings!B', '')) - 1
            tabs[tab][rowNum][1] = values[0][0]
          } else {
            tabs[tab] = values
          }
          return {}
        },
        async batchUpdate() {
          return {}
        },
        async append({ range, requestBody }) {
          const tab = range.split('!')[0]
          tabs[tab] = [...(tabs[tab] || []), ...requestBody.values]
          return {}
        },
      },
    },
  }

  return { client, tabs }
}

describe('GoogleSheetsConfigurationAdapter', () => {
  it('returns null when both Chips and Settings tabs are missing or empty', async () => {
    const { client } = createFakeSheetsClient({})
    const adapter = new GoogleSheetsConfigurationAdapter({ client, spreadsheetId: 'sheet-1' })
    expect(await adapter.read()).toBeNull()
  })

  it('reads, migrates legacy chip_ids, and writes cascade deletions back to Chips and Settings tabs', async () => {
    const { client, tabs } = createFakeSheetsClient({
      Chips: [
        ['Strategies', 'Emotions'],
        ['Breakout', 'Calm'],
        ['Pullback', 'FOMO'],
      ],
      Settings: [
        ['Key', 'Value'],
        [
          'chip_layout',
          JSON.stringify({
            panels: [
              { id: 'Strategies', title: 'Strategies', chip_ids: ['Strategies'] },
              { id: 'Emotions', title: 'Emotions', categories: ['Emotions'] },
            ],
            visibleTradeFormChips: ['Strategies', 'Emotions'],
          }),
        ],
        [
          'strategyChecklists',
          JSON.stringify({
            Default: { rules: [], tiers: [] },
            Breakout: { rules: [{ description: 'Vol', weight: 10, isMandatory: true }], tiers: [] },
          }),
        ],
      ],
    })

    const adapter = new GoogleSheetsConfigurationAdapter({ client, spreadsheetId: 'sheet-1' })
    const store = createJournalConfigurationStore(adapter)

    const loaded = await store.load()
    expect(loaded.categories).toEqual([
      { id: 'Strategies', values: ['Breakout', 'Pullback'] },
      { id: 'Emotions', values: ['Calm', 'FOMO'] },
    ])
    expect(loaded.panels[0]).toEqual({
      id: 'Strategies',
      title: 'Strategies',
      categories: ['Strategies'],
    })

    const afterDelete = await store.deleteCategory('Strategies')
    expect(afterDelete.categories).toEqual([{ id: 'Emotions', values: ['Calm', 'FOMO'] }])
    expect(afterDelete.panels[0].categories).toEqual([])
    expect(afterDelete.visibleTradeFormChips).toEqual(['Emotions'])
    expect(afterDelete.strategyChecklists).not.toHaveProperty('Breakout')

    // Persisted tabs match cascaded configuration
    expect(tabs.Chips[0]).toEqual(['Emotions'])
    const savedLayout = JSON.parse(String(tabs.Settings.find(r => r[0] === 'chip_layout')?.[1]))
    expect(savedLayout.panels[0].chip_ids).toBeUndefined()
    expect(savedLayout.visibleTradeFormChips).toEqual(['Emotions'])

    // Deleting remaining category clears Chips cleanly without calling update on empty array
    const updateSpy = vi.spyOn(client.spreadsheets.values, 'update')
    await store.deleteCategory('Emotions')
    expect(tabs.Chips).toEqual([])
    expect(updateSpy).not.toHaveBeenCalledWith(expect.objectContaining({ range: 'Chips!A1' }))
  })
})
