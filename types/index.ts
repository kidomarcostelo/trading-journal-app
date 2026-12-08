export type TradeStatus = 'Open' | 'Closed' | 'Cancelled' | 'Missed'
export type TradeMarket = 'Crypto' | 'Forex' | 'Indices' | 'Stocks' | 'Commodities'
export type TradeDirection = 'Long' | 'Short'

export interface ChipOption {
  label: string
  color?: string // Optional, as we might just have string values now
}

export interface TagCategory {
  id: string // The header name (e.g., "Strategies")
  values: string[] // The column values
}

export type ChipCategory = TagCategory

// Deprecating the old ChipConfig for now, or aliasing it
export type ChipConfig = TagCategory

export interface JournalPanelConfig {
  id: string
  title: string
  categories: string[]
}

export interface StrategyChecklistEntry {
  rules: ChecklistRule[]
  tiers: TierThreshold[]
}

export interface JournalConfiguration {
  categories: TagCategory[]
  panels: JournalPanelConfig[]
  visibleTradeFormChips: string[]
  strategyChecklists: StrategyChecklistConfig
}

export type TradeEntry = Partial<Trade> & Record<string, any>

export interface ChecklistRule {
  description: string
  weight: number
  isMandatory: boolean
}

export interface TierThreshold {
  label: string
  threshold: number
}

export type StrategyChecklistConfig = Record<string, {
  rules: ChecklistRule[]
  tiers: TierThreshold[]
}>

export interface Trade {
  id: string
  createdAt: string

  // Core Fields
  pair?: string
  direction?: TradeDirection | (string & {})
  market?: TradeMarket | (string & {})
  status?: TradeStatus | (string & {})
  date?: string
  exitDate?: string

  // Metrics
  entryPrice?: number
  exitPrice?: number
  size?: number
  pnl?: number
  risk?: number
  rr?: number
  mae?: number
  mfe?: number

  // Media & Journals
  beforePictures: string[]
  afterPictures: string[]
  beforeJournal?: string
  duringJournal?: string
  afterJournal?: string
  reviewJournal?: string

  // Checklist & Behavioral Execution
  checklistScore?: number
  tier?: string
  checklistRulesChecked: string[]
  rulesFollowed?: boolean
  mentalCategory?: string
  mentalGame: string[]
  tacticalCategory?: string
  tacticalSkill: string[]
  session?: string

  // Dynamic Tag Categories and Preserved Extra Spreadsheet Columns
  tags: Record<string, string[]>
  customFields: Record<string, string>
}

export type NewTradeInput = Partial<Omit<Trade, 'id' | 'createdAt'>> & {
  id?: string
  createdAt?: string
}

export type TradePatch = Partial<{
  [K in keyof Omit<Trade, 'id' | 'customFields'>]: Trade[K] | null
}>

export interface AppConfig {
  spreadsheetId: string
  chips: ChipCategory[]
}

export type SessionMode = 'demo' | 'guest' | 'user'

export interface SessionUserProfile {
  email: string
  name?: string
  picture?: string
  isGuest: boolean
}

export interface JournalEntry {
  id: string
  title: string
  lastOpenedAt: string
}

export interface JournalManifest {
  activeJournalId: string | null
  journals: JournalEntry[]
}

export interface ClientSessionContext {
  mode: SessionMode
  user: SessionUserProfile | null
  activeSpreadsheetId: string | null
  canPersist: boolean
  canUploadMedia: boolean
  needsReauth: boolean
  needsJournalSetup: boolean
}
