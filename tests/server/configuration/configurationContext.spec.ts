import { describe, it, expect, vi } from 'vitest'
import { resolveJournalConfigurationForContext } from '../../../server/configuration/configurationContext'
import { resolveTradeRepositoryForContext } from '../../../server/repositories/tradeRepositoryContext'
import { NoActiveJournalError, ReauthRequiredError, type SessionContext } from '../../../server/session/sessionContext'
import { DEFAULT_DEMO_CONFIGURATION } from '../../../utils/journalConfiguration'

function makeContext(overrides: Partial<SessionContext>): SessionContext {
  return {
    mode: 'user',
    user: { email: 'trader@gmail.com', isGuest: false },
    activeSpreadsheetId: 'sheet-1',
    canPersist: true,
    canUploadMedia: true,
    needsReauth: false,
    toClientContext: vi.fn(),
    getGoogleAuthClient: vi.fn(),
    getGoogleSheetsClient: vi.fn(),
    getJournalManifestStore: vi.fn(),
    resolveActiveSpreadsheetId: async () => 'sheet-1',
    setActiveSpreadsheetId: vi.fn(),
    ...overrides,
  }
}

describe('resolveJournalConfigurationForContext', () => {
  it('returns sandboxed demo configuration for guest/demo sessions without writing to Sheets', async () => {
    const updateSpy = vi.fn()
    const ctx = makeContext({
      mode: 'guest',
      canPersist: false,
      activeSpreadsheetId: null,
      resolveActiveSpreadsheetId: async () => null,
      getGoogleSheetsClient: async () => ({ spreadsheets: { values: { update: updateSpy } } }) as any,
    })

    const resolved = await resolveJournalConfigurationForContext(ctx)
    expect(resolved.isDemoOrGuest).toBe(true)
    expect(resolved.canPersist).toBe(false)

    const loaded = await resolved.store.load()
    expect(loaded).toEqual(DEFAULT_DEMO_CONFIGURATION)

    const updated = await resolved.store.deleteCategory('Strategies')
    expect(updated.categories.some(c => c.id === 'Strategies')).toBe(false)
    expect(updateSpy).not.toHaveBeenCalled()
  })

  it('returns empty configuration on read and throws NoActiveJournalError on write when user has no active Journal', async () => {
    const ctx = makeContext({
      activeSpreadsheetId: null,
      resolveActiveSpreadsheetId: async () => null,
    })

    const readResolved = await resolveJournalConfigurationForContext(ctx)
    const loaded = await readResolved.store.load()
    expect(loaded.categories).toEqual([])
    expect(loaded.panels).toEqual([])

    await expect(
      resolveJournalConfigurationForContext(ctx, { requireWritableSpreadsheet: true })
    ).rejects.toThrow(NoActiveJournalError)
  })

  it('triggers ReauthRequiredError on write when user session needs reauth', async () => {
    const ctx = makeContext({
      canPersist: false,
      needsReauth: true,
      getGoogleSheetsClient: async () => {
        throw new ReauthRequiredError()
      },
    })

    await expect(
      resolveJournalConfigurationForContext(ctx, { requireWritableSpreadsheet: true })
    ).rejects.toThrow(ReauthRequiredError)
  })

  it('coordinates trade pair registration through JournalConfiguration for user mode and omits it in demo/guest mode', async () => {
    const guestCtx = makeContext({
      mode: 'guest',
      canPersist: false,
      activeSpreadsheetId: 'demo-sheet-1',
      resolveActiveSpreadsheetId: async () => 'demo-sheet-1',
    })
    const guestRepoCtx = await resolveTradeRepositoryForContext(guestCtx)
    expect(guestRepoCtx.registerNewPair).toBeUndefined()

    const tabs: Record<string, unknown[][]> = {
      Chips: [
        ['Pairs', 'Strategies'],
        ['BTC/USD', 'Breakout'],
      ],
      Settings: [
        ['Key', 'Value'],
        ['chip_layout', JSON.stringify({ panels: [{ id: 'Strategies', title: 'Strategies', categories: ['Strategies'] }] })],
        ['strategyChecklists', JSON.stringify({})],
      ],
    }

    const fakeClient = {
      spreadsheets: {
        get: async () => ({
          data: { sheets: Object.keys(tabs).map((title, idx) => ({ properties: { title, sheetId: idx + 1 } })) },
        }),
        batchUpdate: async () => ({}),
        values: {
          get: async ({ range, majorDimension }: { range: string; majorDimension?: string }) => {
            const tab = range.split('!')[0]
            const rows = tabs[tab] || []
            if (majorDimension === 'COLUMNS') {
              const cols = rows[0]?.length || 0
              return { data: { values: Array.from({ length: cols }, (_, c) => rows.map(r => r[c] ?? '')) } }
            }
            return { data: { values: rows } }
          },
          clear: async ({ range }: { range: string }) => {
            tabs[range.split('!')[0]] = []
            return {}
          },
          update: async ({ range, requestBody }: { range: string; requestBody: { majorDimension?: string; values: string[][] } }) => {
            const tab = range.split('!')[0]
            if (requestBody.majorDimension === 'COLUMNS') {
              const maxRows = requestBody.values.reduce((m, c) => Math.max(m, c.length), 0)
              tabs[tab] = Array.from({ length: maxRows }, (_, r) => requestBody.values.map(c => c[r] ?? ''))
            } else if (tab === 'Settings' && range.startsWith('Settings!B')) {
              const rowIdx = Number(range.replace('Settings!B', '')) - 1
              tabs[tab][rowIdx][1] = requestBody.values[0][0]
            }
            return {}
          },
          append: async ({ range, requestBody }: { range: string; requestBody: { values: string[][] } }) => {
            const tab = range.split('!')[0]
            tabs[tab] = [...(tabs[tab] || []), ...requestBody.values]
            return {}
          },
        },
      },
    } as any

    const userCtx = makeContext({
      mode: 'user',
      canPersist: true,
      activeSpreadsheetId: 'user-sheet-1',
      resolveActiveSpreadsheetId: async () => 'user-sheet-1',
      getGoogleSheetsClient: async () => fakeClient,
    })

    const userRepoCtx = await resolveTradeRepositoryForContext(userCtx)
    expect(userRepoCtx.registerNewPair).toBeTypeOf('function')
    await userRepoCtx.registerNewPair!('SOL/USD')

    expect(tabs.Chips.map(r => r[0])).toEqual(['Pairs', 'BTC/USD', 'SOL/USD'])
  })
})
