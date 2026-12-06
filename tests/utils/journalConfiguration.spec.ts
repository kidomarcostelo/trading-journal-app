import { describe, it, expect } from 'vitest'
import {
  createJournalConfigurationStore,
  DEFAULT_DEMO_CONFIGURATION,
  DEFAULT_TRADE_FORM_CHIPS,
  InMemoryJournalConfigurationAdapter,
  normalizeJournalConfiguration,
} from '../../utils/journalConfiguration'

describe('Journal Configuration Module', () => {
  it('loads default empty configuration or injected demo configuration with canonical categories schema (no chip_ids)', async () => {
    const emptyStore = createJournalConfigurationStore(new InMemoryJournalConfigurationAdapter())
    const empty = await emptyStore.load()
    expect(empty).toEqual({
      categories: [],
      panels: [],
      visibleTradeFormChips: [...DEFAULT_TRADE_FORM_CHIPS],
      strategyChecklists: {},
    })

    const demoStore = createJournalConfigurationStore(new InMemoryJournalConfigurationAdapter(), {
      defaultConfiguration: DEFAULT_DEMO_CONFIGURATION,
    })
    const demo = await demoStore.load()
    expect(demo.categories.length).toBeGreaterThan(0)
    expect(demo.panels.length).toBeGreaterThan(0)
    for (const panel of demo.panels) {
      expect(Array.isArray(panel.categories)).toBe(true)
      expect((panel as unknown as { chip_ids?: unknown }).chip_ids).toBeUndefined()
    }
    expect(demo.visibleTradeFormChips).toEqual(['Strategies', 'Setups'])
    expect(Object.keys(demo.strategyChecklists)).toContain('Breakout')
  })

  it('migrates legacy strategy/psychology layouts, chip_ids panels, and legacy checklistRules/tierThresholds', async () => {
    const legacyAdapter = new InMemoryJournalConfigurationAdapter({
      categories: [
        { id: 'Strategies', values: ['Breakout', 'Pullback'] },
        { id: 'Emotions', values: ['Calm', 'FOMO'] },
      ],
      chip_layout: {
        strategy: ['Strategies'],
        psychology: ['Emotions'],
        visibleTradeFormChips: ['Strategies'],
      },
      checklistRules: [{ description: 'Follow plan', weight: 10, isMandatory: true }],
      tierThresholds: [{ label: 'A+', threshold: 10 }],
    })

    const store = createJournalConfigurationStore(legacyAdapter)
    const loaded = await store.load()

    expect(loaded.panels).toEqual([
      { id: 'strategy', title: 'Strategy & Tags', categories: ['Strategies'] },
      { id: 'psychology', title: 'Psychology', categories: ['Emotions'] },
    ])
    expect(loaded.visibleTradeFormChips).toEqual(['Strategies'])
    expect(loaded.strategyChecklists).toEqual({
      Default: {
        rules: [{ description: 'Follow plan', weight: 10, isMandatory: true }],
        tiers: [{ label: 'A+', threshold: 10 }],
      },
    })

    const chipIdsNormalized = normalizeJournalConfiguration({
      chip_layout: {
        panels: [
          { id: 'p1', title: 'Execution', chip_ids: ['Strategies', 'Strategies'] },
        ],
      },
      strategyChecklists: {},
    })
    expect(chipIdsNormalized.panels).toEqual([
      { id: 'p1', title: 'Execution', categories: ['Strategies'] },
    ])
    expect((chipIdsNormalized.panels[0] as unknown as { chip_ids?: unknown }).chip_ids).toBeUndefined()
  })

  it('cascades tag category deletion across panels, visibleTradeFormChips, and strategyChecklists while preserving Default and shared tags', async () => {
    const adapter = new InMemoryJournalConfigurationAdapter({
      categories: [
        { id: 'Strategies', values: ['Breakout', 'SharedTag'] },
        { id: 'Setups', values: ['SharedTag', 'Retest'] },
        { id: 'Emotions', values: ['Calm'] },
      ],
      panels: [
        { id: 'p1', title: 'Execution', categories: ['Strategies', 'Setups'] },
        { id: 'p2', title: 'Mindset', categories: ['Emotions'] },
      ],
      visibleTradeFormChips: ['Strategies', 'Emotions'],
      strategyChecklists: {
        Default: {
          rules: [{ description: 'Global rule', weight: 10, isMandatory: true }],
          tiers: [{ label: 'A', threshold: 10 }],
        },
        Breakout: {
          rules: [{ description: 'Breakout volume', weight: 25, isMandatory: true }],
          tiers: [{ label: 'S', threshold: 25 }],
        },
        SharedTag: {
          rules: [{ description: 'Shared rule', weight: 15, isMandatory: false }],
          tiers: [],
        },
      },
    })

    const store = createJournalConfigurationStore(adapter)
    const afterDelete = await store.deleteCategory('Strategies')

    expect(afterDelete.categories.map(c => c.id)).toEqual(['Setups', 'Emotions'])
    expect(afterDelete.panels).toEqual([
      { id: 'p1', title: 'Execution', categories: ['Setups'] },
      { id: 'p2', title: 'Mindset', categories: ['Emotions'] },
    ])
    expect(afterDelete.visibleTradeFormChips).toEqual(['Emotions'])
    expect(afterDelete.strategyChecklists).toHaveProperty('Default')
    expect(afterDelete.strategyChecklists).toHaveProperty('SharedTag')
    expect(afterDelete.strategyChecklists).not.toHaveProperty('Breakout')

    // Also cascades when deleting via save() or update({ categories })
    const afterUpdate = await store.update({
      categories: [{ id: 'Emotions', values: ['Calm'] }],
    })
    expect(afterUpdate.panels).toEqual([
      { id: 'p1', title: 'Execution', categories: [] },
      { id: 'p2', title: 'Mindset', categories: ['Emotions'] },
    ])
    expect(afterUpdate.strategyChecklists).not.toHaveProperty('SharedTag')
    expect(afterUpdate.strategyChecklists).toHaveProperty('Default')
  })

  it('registers newly logged trade pairs into Pairs category without duplicating existing entries', async () => {
    const adapter = new InMemoryJournalConfigurationAdapter({
      categories: [
        { id: 'Pairs', values: ['BTC/USD'] },
        { id: 'Strategies', values: ['Breakout'] },
      ],
      panels: [{ id: 'p1', title: 'Execution', categories: ['Strategies'] }],
      visibleTradeFormChips: ['Strategies'],
      strategyChecklists: {},
    })
    const store = createJournalConfigurationStore(adapter)

    expect(await store.registerPair('btc/usd')).toBe(false)
    expect(await store.registerPair('ETH/USD')).toBe(true)

    const loaded = await store.load()
    expect(loaded.categories.find(c => c.id === 'Pairs')?.values).toEqual(['BTC/USD', 'ETH/USD'])
  })
})
