import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readBody } from 'h3'
import getConfigHandler from '../../../server/api/configuration/index.get'
import putConfigHandler from '../../../server/api/configuration/index.put'
import * as configContextMod from '../../../server/configuration/configurationContext'
import {
  createJournalConfigurationStore,
  DEFAULT_DEMO_CONFIGURATION,
  InMemoryJournalConfigurationAdapter,
} from '../../../utils/journalConfiguration'

vi.mock('h3', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    defineEventHandler: (fn: any) => fn,
    readBody: vi.fn(),
  }
})

vi.mock('../../../server/configuration/configurationContext', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    resolveJournalConfiguration: vi.fn(),
  }
})

describe('Unified Configuration API (/api/configuration)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('loads normalized configuration and handles full save, partial update, and deleteCategoryId cascades', async () => {
    const adapter = new InMemoryJournalConfigurationAdapter({
      categories: [
        { id: 'Strategies', values: ['Breakout', 'Pullback'] },
        { id: 'Emotions', values: ['Calm'] },
      ],
      chip_layout: {
        panels: [{ id: 'p1', title: 'Main', chip_ids: ['Strategies', 'Emotions'] }],
        visibleTradeFormChips: ['Strategies', 'Emotions'],
      },
      strategyChecklists: {
        Default: { rules: [{ description: 'Base', weight: 5, isMandatory: false }], tiers: [] },
        Breakout: { rules: [{ description: 'Vol', weight: 10, isMandatory: true }], tiers: [] },
      },
    })
    const store = createJournalConfigurationStore(adapter)

    vi.mocked(configContextMod.resolveJournalConfiguration).mockResolvedValue({
      store,
      mode: 'user',
      canPersist: true,
      isDemoOrGuest: false,
    })

    const loaded = await getConfigHandler({} as any)
    expect(loaded.panels).toEqual([{ id: 'p1', title: 'Main', categories: ['Strategies', 'Emotions'] }])

    vi.mocked(readBody).mockResolvedValue({ deleteCategoryId: 'Strategies' })
    const afterDelete = await putConfigHandler({} as any)
    expect(afterDelete.success).toBe(true)
    expect(afterDelete.persisted).toBe(true)
    expect(afterDelete.configuration.categories.map(c => c.id)).toEqual(['Emotions'])
    expect(afterDelete.configuration.panels[0].categories).toEqual(['Emotions'])
    expect(afterDelete.configuration.visibleTradeFormChips).toEqual(['Emotions'])
    expect(afterDelete.configuration.strategyChecklists).not.toHaveProperty('Breakout')
    expect(afterDelete.configuration.strategyChecklists).toHaveProperty('Default')
  })

  it('returns persisted=false in demo/guest mode and rejects non-object bodies with 400', async () => {
    const store = createJournalConfigurationStore(
      new InMemoryJournalConfigurationAdapter(DEFAULT_DEMO_CONFIGURATION)
    )
    vi.mocked(configContextMod.resolveJournalConfiguration).mockResolvedValue({
      store,
      mode: 'guest',
      canPersist: false,
      isDemoOrGuest: true,
    })

    vi.mocked(readBody).mockResolvedValue({ panels: [] })
    const sandboxResult = await putConfigHandler({} as any)
    expect(sandboxResult.persisted).toBe(false)
    expect(sandboxResult.configuration.panels).toEqual([])

    vi.mocked(readBody).mockResolvedValue(['invalid'])
    await expect(putConfigHandler({} as any)).rejects.toMatchObject({ statusCode: 400 })
  })
})
