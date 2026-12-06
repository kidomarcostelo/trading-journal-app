import type {
  ChecklistRule,
  JournalConfiguration,
  JournalPanelConfig,
  StrategyChecklistConfig,
  StrategyChecklistEntry,
  TagCategory,
  TierThreshold,
} from '~/types'

export const DEFAULT_TRADE_FORM_CHIPS: readonly string[] = ['Strategies', 'Setups']

export const DEFAULT_TAG_CATEGORIES: TagCategory[] = [
  {
    id: 'Strategies',
    values: ['Breakout', 'Pullback', 'Gap & Go', 'VWAP Bounce', 'Mean Reversion', 'Trend Continuation', 'Support/Resistance'],
  },
  {
    id: 'Setups',
    values: ['A+ High Probability', 'Flag Break', 'Double Bottom', 'Opening Range Breakout', 'Liquidity Sweep', 'Retest'],
  },
  {
    id: 'Emotions',
    values: ['Disciplined', 'Calm & Patient', 'Slight FOMO', 'Hesitant', 'Confident', 'Revenge Tendency', 'Fully Focused'],
  },
  {
    id: 'Timeframe',
    values: ['1m', '5m', '15m', '1h', '4h', 'Daily', 'Weekly'],
  },
  {
    id: 'RiskProfile',
    values: ['1R Conservative', '2R Standard', '3R+ Aggressive', 'Scaled Entry'],
  },
]

export const DEFAULT_DEMO_CONFIGURATION: JournalConfiguration = {
  categories: DEFAULT_TAG_CATEGORIES.map(c => ({ id: c.id, values: [...c.values] })),
  panels: [
    { id: 'Strategies', title: 'Strategies', categories: ['Strategies'] },
    { id: 'Setups', title: 'Setups', categories: ['Setups'] },
    { id: 'Emotions', title: 'Emotions & Psychology', categories: ['Emotions'] },
    { id: 'Timeframe', title: 'Timeframe', categories: ['Timeframe'] },
  ],
  visibleTradeFormChips: [...DEFAULT_TRADE_FORM_CHIPS],
  strategyChecklists: {
    Breakout: {
      rules: [
        { description: 'Daily chart in confirmed uptrend (above 20 EMA)', weight: 25, isMandatory: true },
        { description: 'Volume on breakout > 1.5x 20-day average', weight: 25, isMandatory: true },
        { description: 'Defined risk level & stop loss placed prior to entry', weight: 25, isMandatory: true },
        { description: 'Risk to reward ratio >= 2:1', weight: 15, isMandatory: false },
        { description: 'Catalyst or news confirmation aligned', weight: 10, isMandatory: false },
      ],
      tiers: [
        { label: 'Tier 1 (A+)', threshold: 90 },
        { label: 'Tier 2 (B)', threshold: 75 },
        { label: 'Tier 3 (C)', threshold: 60 },
      ],
    },
    Pullback: {
      rules: [
        { description: 'Key support level retested on lower volume', weight: 30, isMandatory: true },
        { description: 'Bullish reversal candlestick pattern formed', weight: 30, isMandatory: true },
        { description: 'Risk clearly defined below support swing low', weight: 20, isMandatory: true },
        { description: 'Market index (SPY/QQQ) confirming direction', weight: 20, isMandatory: false },
      ],
      tiers: [
        { label: 'Tier 1 (A+)', threshold: 85 },
        { label: 'Tier 2 (B)', threshold: 70 },
        { label: 'Tier 3 (C)', threshold: 50 },
      ],
    },
  },
}

const CHECKLIST_SOURCE_CATEGORY_NAMES = new Set([
  'strategies',
  'strategy',
  'entry strategies',
  'setups',
  'setup',
])

export interface LegacyChipLayout {
  strategy?: unknown
  psychology?: unknown
  panels?: unknown
  visibleTradeFormChips?: unknown
}

export interface RawJournalConfiguration {
  categories?: unknown
  panels?: unknown
  visibleTradeFormChips?: unknown
  strategyChecklists?: unknown
  chip_layout?: unknown
  strategy?: unknown
  psychology?: unknown
  checklistRules?: unknown
  tierThresholds?: unknown
}

export type JournalConfigurationPatch = Partial<JournalConfiguration>

export interface JournalConfigurationStorageAdapter {
  read(): Promise<RawJournalConfiguration | null>
  write(config: JournalConfiguration): Promise<JournalConfiguration>
}

export interface JournalConfigurationStoreOptions {
  defaultConfiguration?: JournalConfiguration
}

export interface JournalConfigurationStore {
  load(): Promise<JournalConfiguration>
  save(config: RawJournalConfiguration): Promise<JournalConfiguration>
  update(patch: JournalConfigurationPatch): Promise<JournalConfiguration>
  deleteCategory(categoryId: string): Promise<JournalConfiguration>
  saveChecklist(
    strategyName: string,
    rules: ChecklistRule[],
    tiers: TierThreshold[]
  ): Promise<JournalConfiguration>
  registerPair(pair: string): Promise<boolean>
}

export function createEmptyJournalConfiguration(): JournalConfiguration {
  return {
    categories: [],
    panels: [],
    visibleTradeFormChips: [...DEFAULT_TRADE_FORM_CHIPS],
    strategyChecklists: {},
  }
}

export function cloneJournalConfiguration(config: JournalConfiguration): JournalConfiguration {
  return {
    categories: config.categories.map(c => ({ id: c.id, values: [...c.values] })),
    panels: config.panels.map(p => ({ id: p.id, title: p.title, categories: [...p.categories] })),
    visibleTradeFormChips: [...config.visibleTradeFormChips],
    strategyChecklists: Object.fromEntries(
      Object.entries(config.strategyChecklists).map(([strategy, entry]) => [
        strategy,
        {
          rules: entry.rules.map(r => ({ ...r })),
          tiers: entry.tiers.map(t => ({ ...t })),
        },
      ])
    ),
  }
}

function normalizeStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of raw) {
    const text = String(item ?? '').trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    result.push(text)
  }
  return result
}

export function normalizeTagCategories(raw: unknown): TagCategory[] {
  if (!Array.isArray(raw)) return []
  const byId = new Map<string, TagCategory>()
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const record = entry as { id?: unknown; values?: unknown }
    const id = typeof record.id === 'string' ? record.id.trim() : String(record.id ?? '').trim()
    if (!id) continue
    const values = normalizeStringList(record.values)
    const existing = byId.get(id)
    if (existing) {
      for (const v of values) {
        if (!existing.values.includes(v)) existing.values.push(v)
      }
    } else {
      byId.set(id, { id, values })
    }
  }
  return Array.from(byId.values())
}

/**
 * Parse column-major `Chips!A:ZZ` grid rows (`[header, ...values]`) into canonical `TagCategory[]`.
 */
export function parseChipsColumns(columns: unknown[][] | null | undefined): TagCategory[] {
  if (!columns || columns.length === 0) return []
  const raw = columns.map(col => ({
    id: String(col[0] ?? '').trim(),
    values: col.slice(1).map(v => String(v ?? '').trim()).filter(Boolean),
  }))
  return normalizeTagCategories(raw)
}

/**
 * Serialize canonical `TagCategory[]` into column-major arrays suitable for `Chips!A:ZZ`.
 */
export function serializeChipsColumns(categories: readonly TagCategory[]): string[][] {
  return categories.map(cat => [cat.id, ...cat.values])
}

function normalizePanel(raw: unknown, index: number): JournalPanelConfig | null {
  if (!raw || typeof raw !== 'object') return null
  const panel = raw as {
    id?: unknown
    title?: unknown
    categories?: unknown
    chip_ids?: unknown
  }
  const id = typeof panel.id === 'string' && panel.id.trim() ? panel.id.trim() : `panel-${index + 1}`
  const title = typeof panel.title === 'string' ? panel.title : ''
  const rawCategories = Array.isArray(panel.categories)
    ? panel.categories
    : Array.isArray(panel.chip_ids)
      ? panel.chip_ids
      : []

  return {
    id,
    title,
    categories: normalizeStringList(rawCategories),
  }
}

function normalizeLayoutAndVisibility(raw: RawJournalConfiguration): {
  panels: JournalPanelConfig[]
  visibleTradeFormChips: string[]
} {
  const layoutSource =
    raw.chip_layout && typeof raw.chip_layout === 'object' && !Array.isArray(raw.chip_layout)
      ? (raw.chip_layout as LegacyChipLayout)
      : (raw as LegacyChipLayout)

  let panels: JournalPanelConfig[] = []
  if (Array.isArray(raw.panels)) {
    panels = raw.panels
      .map((panel, index) => normalizePanel(panel, index))
      .filter((panel): panel is JournalPanelConfig => panel !== null)
  } else if (layoutSource.strategy !== undefined || layoutSource.psychology !== undefined) {
    if (Array.isArray(layoutSource.strategy)) {
      panels.push({
        id: 'strategy',
        title: 'Strategy & Tags',
        categories: normalizeStringList(layoutSource.strategy),
      })
    }
    if (Array.isArray(layoutSource.psychology)) {
      panels.push({
        id: 'psychology',
        title: 'Psychology',
        categories: normalizeStringList(layoutSource.psychology),
      })
    }
  } else if (Array.isArray(layoutSource.panels)) {
    panels = layoutSource.panels
      .map((panel, index) => normalizePanel(panel, index))
      .filter((panel): panel is JournalPanelConfig => panel !== null)
  }

  const visibleTradeFormChips = Array.isArray(raw.visibleTradeFormChips)
    ? normalizeStringList(raw.visibleTradeFormChips)
    : Array.isArray(layoutSource.visibleTradeFormChips)
      ? normalizeStringList(layoutSource.visibleTradeFormChips)
      : [...DEFAULT_TRADE_FORM_CHIPS]

  return { panels, visibleTradeFormChips }
}

function normalizeChecklistRules(rawRules: unknown): ChecklistRule[] {
  if (!Array.isArray(rawRules)) return []
  return rawRules
    .filter((rule): rule is Record<string, unknown> => Boolean(rule && typeof rule === 'object'))
    .map(rule => ({
      description: String(rule.description ?? ''),
      weight: Number.isFinite(Number(rule.weight)) ? Number(rule.weight) : 0,
      isMandatory: Boolean(rule.isMandatory),
    }))
}

function normalizeTierThresholds(rawTiers: unknown): TierThreshold[] {
  if (!Array.isArray(rawTiers)) return []
  return rawTiers
    .filter((tier): tier is Record<string, unknown> => Boolean(tier && typeof tier === 'object'))
    .map(tier => ({
      label: String(tier.label ?? ''),
      threshold: Number.isFinite(Number(tier.threshold)) ? Number(tier.threshold) : 0,
    }))
}

function normalizeStrategyChecklists(raw: RawJournalConfiguration): StrategyChecklistConfig {
  const result: StrategyChecklistConfig = {}
  if (raw.strategyChecklists && typeof raw.strategyChecklists === 'object' && !Array.isArray(raw.strategyChecklists)) {
    for (const [rawKey, entry] of Object.entries(raw.strategyChecklists as Record<string, unknown>)) {
      const key = rawKey.trim()
      if (!key || !entry || typeof entry !== 'object') continue
      const candidate = entry as { rules?: unknown; tiers?: unknown }
      result[key] = {
        rules: normalizeChecklistRules(candidate.rules),
        tiers: normalizeTierThresholds(candidate.tiers),
      }
    }
    if (Object.keys(result).length > 0) {
      return result
    }
  }

  if (raw.checklistRules !== undefined || raw.tierThresholds !== undefined) {
    result.Default = {
      rules: normalizeChecklistRules(raw.checklistRules),
      tiers: normalizeTierThresholds(raw.tierThresholds),
    }
  }

  return result
}

/**
 * Normalize and migrate any canonical or legacy (`strategy`/`psychology`, `chip_ids`,
 * `checklistRules`/`tierThresholds`) configuration payload into the single `JournalConfiguration` schema.
 */
export function normalizeJournalConfiguration(raw: unknown): JournalConfiguration {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyJournalConfiguration()
  }

  const input = raw as RawJournalConfiguration
  const categories = normalizeTagCategories(input.categories)
  const { panels, visibleTradeFormChips } = normalizeLayoutAndVisibility(input)
  const strategyChecklists = normalizeStrategyChecklists(input)

  return {
    categories,
    panels,
    visibleTradeFormChips,
    strategyChecklists,
  }
}

export function isChecklistSourceCategory(categoryId: string): boolean {
  return CHECKLIST_SOURCE_CATEGORY_NAMES.has(categoryId.trim().toLowerCase())
}

/**
 * Derive selectable strategy checklist contexts (`['Default', ...values]`) from the tag library.
 */
export function extractChecklistStrategies(categories: readonly TagCategory[]): string[] {
  const strategyCat = categories.find(cat => isChecklistSourceCategory(cat.id))
  if (!strategyCat) return ['Default']
  const result = ['Default']
  for (const val of strategyCat.values) {
    if (val && val !== 'Default' && !result.includes(val)) {
      result.push(val)
    }
  }
  return result
}

/**
 * Cascade removal of deleted tag categories across panel layouts, visible trade-form chips,
 * and strategy checklist mappings (always preserving `'Default'` and tags shared by remaining categories).
 */
export function cascadeCategoryDeletion(
  config: JournalConfiguration,
  deletedCategories: readonly TagCategory[]
): JournalConfiguration {
  const cloned = cloneJournalConfiguration(config)
  if (deletedCategories.length === 0) return cloned

  const deletedIds = new Set(deletedCategories.map(c => c.id.trim()).filter(Boolean))
  const remainingCategories = cloned.categories.filter(c => !deletedIds.has(c.id.trim()))
  const remainingIds = new Set(remainingCategories.map(c => c.id.trim()))
  const remainingTagValues = new Set(remainingCategories.flatMap(c => c.values))

  const checklistKeysToPrune = new Set<string>()
  for (const deleted of deletedCategories) {
    const id = deleted.id.trim()
    if (id && id !== 'Default') {
      checklistKeysToPrune.add(id)
    }
    for (const val of deleted.values) {
      const trimmedVal = val.trim()
      if (trimmedVal && trimmedVal !== 'Default') {
        checklistKeysToPrune.add(trimmedVal)
      }
    }
  }

  const nextChecklists: StrategyChecklistConfig = {}
  for (const [strategyKey, entry] of Object.entries(cloned.strategyChecklists)) {
    const shouldPrune =
      checklistKeysToPrune.has(strategyKey) &&
      !remainingIds.has(strategyKey) &&
      !remainingTagValues.has(strategyKey)
    if (!shouldPrune) {
      nextChecklists[strategyKey] = entry
    }
  }

  return {
    categories: remainingCategories,
    panels: cloned.panels.map(panel => ({
      ...panel,
      categories: panel.categories.filter(catId => !deletedIds.has(catId.trim())),
    })),
    visibleTradeFormChips: cloned.visibleTradeFormChips.filter(catId => !deletedIds.has(catId.trim())),
    strategyChecklists: nextChecklists,
  }
}

/**
 * Delete a tag category by ID from the library and cascade across panels, form visibility, and checklists.
 */
export function deleteTagCategoryFromConfig(
  config: JournalConfiguration,
  categoryId: string
): JournalConfiguration {
  const targetId = categoryId.trim()
  if (!targetId) return cloneJournalConfiguration(config)

  const matching = config.categories.filter(c => c.id.trim() === targetId)
  const deleted = matching.length > 0 ? matching : [{ id: targetId, values: [] }]
  return cascadeCategoryDeletion(config, deleted)
}

function enforceCrossSectionInvariants(
  previous: JournalConfiguration | null,
  next: JournalConfiguration
): JournalConfiguration {
  let result = cloneJournalConfiguration(next)

  if (previous) {
    const nextIds = new Set(result.categories.map(c => c.id.trim()))
    const removedCategories = previous.categories.filter(c => !nextIds.has(c.id.trim()))
    if (removedCategories.length > 0) {
      result = cascadeCategoryDeletion(result, removedCategories)
    }
  }

  // When a non-empty tag library exists, keep panels and trade-form visibility aligned to defined categories.
  if (result.categories.length > 0) {
    const validIds = new Set(result.categories.map(c => c.id))
    result = {
      ...result,
      panels: result.panels.map(panel => ({
        ...panel,
        categories: panel.categories.filter(catId => validIds.has(catId)),
      })),
      visibleTradeFormChips: result.visibleTradeFormChips.filter(catId => validIds.has(catId)),
    }
  }

  return result
}

/**
 * Append a newly logged trade's Pair to the `Pairs` / `Pair` tag category when present.
 */
export function registerPairInConfiguration(
  config: JournalConfiguration,
  rawPair: string
): { config: JournalConfiguration; changed: boolean } {
  const normalizedPair = rawPair.trim()
  if (!normalizedPair) {
    return { config: cloneJournalConfiguration(config), changed: false }
  }

  const pairCategoryIndex = config.categories.findIndex(cat =>
    ['pairs', 'pair'].includes(cat.id.trim().toLowerCase())
  )
  if (pairCategoryIndex === -1) {
    return { config: cloneJournalConfiguration(config), changed: false }
  }

  const targetCategory = config.categories[pairCategoryIndex]
  const alreadyExists = targetCategory.values.some(
    v => v.trim().toLowerCase() === normalizedPair.toLowerCase()
  )
  if (alreadyExists) {
    return { config: cloneJournalConfiguration(config), changed: false }
  }

  const cloned = cloneJournalConfiguration(config)
  cloned.categories[pairCategoryIndex].values.push(normalizedPair)
  return { config: cloned, changed: true }
}

/**
 * In-memory storage adapter implementing `JournalConfigurationStorageAdapter` for unit tests and fallbacks.
 */
export class InMemoryJournalConfigurationAdapter implements JournalConfigurationStorageAdapter {
  private stored: RawJournalConfiguration | null

  constructor(initial: RawJournalConfiguration | null = null) {
    this.stored = initial ? structuredClone(initial) : null
  }

  async read(): Promise<RawJournalConfiguration | null> {
    return this.stored ? structuredClone(this.stored) : null
  }

  async write(config: JournalConfiguration): Promise<JournalConfiguration> {
    const normalized = cloneJournalConfiguration(normalizeJournalConfiguration(config))
    this.stored = normalized
    return cloneJournalConfiguration(normalized)
  }
}

/**
 * Deep Journal Configuration store unifying tag categories, panel layouts, trade-form visibility,
 * strategy checklists, legacy schema migrations, and cascade deletion invariants behind a storage adapter seam.
 */
export function createJournalConfigurationStore(
  adapter: JournalConfigurationStorageAdapter,
  options: JournalConfigurationStoreOptions = {}
): JournalConfigurationStore {
  const fallback = options.defaultConfiguration
    ? cloneJournalConfiguration(normalizeJournalConfiguration(options.defaultConfiguration))
    : createEmptyJournalConfiguration()

  const load = async (): Promise<JournalConfiguration> => {
    const raw = await adapter.read()
    if (raw === null) {
      return cloneJournalConfiguration(fallback)
    }
    return normalizeJournalConfiguration(raw)
  }

  const save = async (nextInput: RawJournalConfiguration): Promise<JournalConfiguration> => {
    const rawPrevious = await adapter.read()
    const previous = rawPrevious ? normalizeJournalConfiguration(rawPrevious) : null
    const nextNormalized = normalizeJournalConfiguration(nextInput)
    const enforced = enforceCrossSectionInvariants(previous, nextNormalized)
    return adapter.write(enforced)
  }

  const update = async (patch: JournalConfigurationPatch): Promise<JournalConfiguration> => {
    const current = await load()
    const merged: JournalConfiguration = {
      categories: patch.categories !== undefined ? normalizeTagCategories(patch.categories) : current.categories,
      panels: patch.panels !== undefined
        ? patch.panels.map((panel, index) => normalizePanel(panel, index)).filter((p): p is JournalPanelConfig => p !== null)
        : current.panels,
      visibleTradeFormChips: patch.visibleTradeFormChips !== undefined
        ? normalizeStringList(patch.visibleTradeFormChips)
        : current.visibleTradeFormChips,
      strategyChecklists: patch.strategyChecklists !== undefined
        ? normalizeStrategyChecklists({ strategyChecklists: patch.strategyChecklists })
        : current.strategyChecklists,
    }
    const enforced = enforceCrossSectionInvariants(current, merged)
    return adapter.write(enforced)
  }

  const deleteCategory = async (categoryId: string): Promise<JournalConfiguration> => {
    const current = await load()
    const updated = deleteTagCategoryFromConfig(current, categoryId)
    return adapter.write(updated)
  }

  const saveChecklist = async (
    strategyName: string,
    rules: ChecklistRule[],
    tiers: TierThreshold[]
  ): Promise<JournalConfiguration> => {
    const current = await load()
    const trimmedStrategy = strategyName.trim() || 'Default'
    const entry: StrategyChecklistEntry = {
      rules: normalizeChecklistRules(rules),
      tiers: normalizeTierThresholds(tiers),
    }
    return update({
      strategyChecklists: {
        ...current.strategyChecklists,
        [trimmedStrategy]: entry,
      },
    })
  }

  const registerPair = async (pair: string): Promise<boolean> => {
    const current = await load()
    const { config: updated, changed } = registerPairInConfiguration(current, pair)
    if (!changed) return false
    await adapter.write(updated)
    return true
  }

  return {
    load,
    save,
    update,
    deleteCategory,
    saveChecklist,
    registerPair,
  }
}
