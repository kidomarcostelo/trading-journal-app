import type { NewTradeInput, Trade, TradePatch } from '~/types'

/** Error raised when a Trade mutation references an unknown Trade ID. */
export class TradeNotFoundError extends Error {
  readonly statusCode = 404

  constructor(tradeId: string) {
    super(`Trade with ID ${tradeId} not found.`)
    this.name = 'TradeNotFoundError'
  }
}

/** Error raised when creating a Trade with an explicit ID that already exists. */
export class DuplicateTradeIdError extends Error {
  readonly statusCode = 409

  constructor(tradeId: string) {
    super(`Trade with ID ${tradeId} already exists.`)
    this.name = 'DuplicateTradeIdError'
  }
}

export interface CoreFieldDescriptor {
  key: keyof Omit<Trade, 'tags' | 'customFields'>
  canonicalHeader: string
  aliases: readonly string[]
  kind: 'string' | 'number' | 'boolean' | 'date' | 'timestamp' | 'images' | 'stringArray'
}

/**
 * Single source of truth for canonical Trade fields and their spreadsheet header aliases.
 * Alias arrays are ordered by preference when a sheet contains multiple legacy columns.
 */
export const CORE_TRADE_FIELDS: readonly CoreFieldDescriptor[] = [
  { key: 'id', canonicalHeader: 'ID', aliases: ['id', 'trade id', 'tradeid'], kind: 'string' },
  { key: 'createdAt', canonicalHeader: 'Created At', aliases: ['created at', 'createdat', 'timestamp'], kind: 'timestamp' },
  { key: 'date', canonicalHeader: 'Date', aliases: ['date', 'date created', 'entry date'], kind: 'date' },
  { key: 'exitDate', canonicalHeader: 'Exit Date', aliases: ['exit date', 'exitdate', 'close date'], kind: 'date' },
  { key: 'pair', canonicalHeader: 'Pair', aliases: ['pair', 'symbol', 'ticker', 'instrument'], kind: 'string' },
  { key: 'direction', canonicalHeader: 'Direction', aliases: ['direction', 'action', 'side', 'type'], kind: 'string' },
  { key: 'market', canonicalHeader: 'Market', aliases: ['market', 'asset class'], kind: 'string' },
  { key: 'status', canonicalHeader: 'Status', aliases: ['status', 'state'], kind: 'string' },
  { key: 'entryPrice', canonicalHeader: 'Entry Price', aliases: ['entry price', 'entryprice', 'entry'], kind: 'number' },
  { key: 'exitPrice', canonicalHeader: 'Exit Price', aliases: ['exit price', 'exitprice', 'exit'], kind: 'number' },
  { key: 'size', canonicalHeader: 'Size', aliases: ['size', 'quantity', 'qty', 'position size', 'lots'], kind: 'number' },
  { key: 'pnl', canonicalHeader: 'PnL', aliases: ['pnl', 'net pnl', 'profit', 'profit/loss', 'gain/loss', 'p/l', 'pnl %'], kind: 'number' },
  { key: 'risk', canonicalHeader: 'Risk', aliases: ['risk', 'risk $', 'risk amount'], kind: 'number' },
  { key: 'rr', canonicalHeader: 'RR', aliases: ['rr', 'r/r', 'risk reward', 'r:r'], kind: 'number' },
  { key: 'mae', canonicalHeader: 'MAE', aliases: ['mae'], kind: 'number' },
  { key: 'mfe', canonicalHeader: 'MFE', aliases: ['mfe'], kind: 'number' },
  {
    key: 'beforePictures',
    canonicalHeader: 'Before Picture',
    aliases: ['before picture', 'before pictures', 'before image', 'before images', 'before img', 'beforepicture', 'beforeimage'],
    kind: 'images',
  },
  {
    key: 'afterPictures',
    canonicalHeader: 'After Picture',
    aliases: ['after picture', 'after pictures', 'after image', 'after images', 'after img', 'afterpicture', 'afterimage'],
    kind: 'images',
  },
  { key: 'beforeJournal', canonicalHeader: 'Before Journal', aliases: ['before journal', 'beforejournal', 'plan notes'], kind: 'string' },
  { key: 'duringJournal', canonicalHeader: 'During Journal', aliases: ['during journal', 'duringjournal', 'execution notes', 'notes'], kind: 'string' },
  { key: 'afterJournal', canonicalHeader: 'After Journal', aliases: ['after journal', 'afterjournal', 'result notes'], kind: 'string' },
  { key: 'reviewJournal', canonicalHeader: 'Review Journal', aliases: ['review journal', 'reviewjournal', 'post mortem'], kind: 'string' },
  { key: 'checklistScore', canonicalHeader: 'Checklist Score', aliases: ['checklist score', 'checklistscore', 'score'], kind: 'number' },
  { key: 'tier', canonicalHeader: 'Tier', aliases: ['tier'], kind: 'string' },
  {
    key: 'checklistRulesChecked',
    canonicalHeader: 'Checklist Rules Checked',
    aliases: ['checklist rules checked', 'checklistruleschecked', 'rules checked'],
    kind: 'stringArray',
  },
  {
    key: 'rulesFollowed',
    canonicalHeader: 'Rules Followed',
    aliases: ['rules followed', 'rulesfollowed', 'rules', 'execution', 'followed rules'],
    kind: 'boolean',
  },
  {
    key: 'mentalCategory',
    canonicalHeader: 'Mental Game Category',
    aliases: ['mental game category', 'mental category', 'mentalcategory', 'psychology', 'mindset'],
    kind: 'string',
  },
  { key: 'mentalGame', canonicalHeader: 'Mental Game', aliases: ['mental game', 'mentalgame'], kind: 'stringArray' },
  {
    key: 'tacticalCategory',
    canonicalHeader: 'Tactical Skill Category',
    aliases: ['tactical skill category', 'tactical category', 'tacticalcategory'],
    kind: 'string',
  },
  { key: 'tacticalSkill', canonicalHeader: 'Tactical Skill', aliases: ['tactical skill', 'tacticalskill'], kind: 'stringArray' },
  { key: 'session', canonicalHeader: 'Session', aliases: ['session'], kind: 'string' },
] as const

const EXCEL_EPOCH_OFFSET_DAYS = 25569
const MS_PER_DAY = 86400 * 1000

const pad2 = (n: number): string => String(n).padStart(2, '0')

/**
 * Normalize dates (ISO strings, MM/DD/YYYY, or Excel serial numbers) without local-timezone day shifts.
 * Day-only values become `YYYY-MM-DD` for `date` mode and `YYYY-MM-DDT00:00:00.000Z` for `timestamp` mode.
 */
export function normalizeDateValue(raw: unknown, mode: 'date' | 'timestamp'): string | undefined {
  if (raw === undefined || raw === null) return undefined
  if (raw instanceof Date) {
    if (isNaN(raw.getTime())) return undefined
    const iso = raw.toISOString()
    if (mode === 'timestamp') return iso
    const isMidnightUtc =
      raw.getUTCHours() === 0 &&
      raw.getUTCMinutes() === 0 &&
      raw.getUTCSeconds() === 0 &&
      raw.getUTCMilliseconds() === 0
    return isMidnightUtc ? iso.slice(0, 10) : iso
  }

  const trimmed = String(raw).trim()
  if (!trimmed) return undefined

  // Excel serial number (integer = day-only, fractional = timestamp)
  const numeric = Number(trimmed)
  if (!isNaN(numeric) && numeric > 20000 && numeric < 200000) {
    const ms = Math.round((numeric - EXCEL_EPOCH_OFFSET_DAYS) * MS_PER_DAY)
    const d = new Date(ms)
    if (isNaN(d.getTime())) return undefined
    const hasFraction = Math.abs(numeric - Math.trunc(numeric)) > 1e-6
    if (mode === 'date' && !hasFraction) {
      return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`
    }
    return d.toISOString()
  }

  // Exact calendar YYYY-MM-DD
  const isoDayMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (isoDayMatch) {
    const ymd = `${isoDayMatch[1]}-${pad2(Number(isoDayMatch[2]))}-${pad2(Number(isoDayMatch[3]))}`
    return mode === 'timestamp' ? `${ymd}T00:00:00.000Z` : ymd
  }

  // US MM/DD/YYYY (day-only)
  const usMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (usMatch) {
    const ymd = `${usMatch[3]}-${pad2(Number(usMatch[1]))}-${pad2(Number(usMatch[2]))}`
    return mode === 'timestamp' ? `${ymd}T00:00:00.000Z` : ymd
  }

  const parsed = new Date(trimmed)
  if (isNaN(parsed.getTime())) return undefined
  return parsed.toISOString()
}

export function normalizeStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map(v => String(v).trim()).filter(Boolean)
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return []
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed)
        if (Array.isArray(parsed)) {
          return parsed.map(v => String(v).trim()).filter(Boolean)
        }
      } catch {
        // Fall through to delimiter parsing
      }
    }
    if (trimmed.includes('\n')) {
      return trimmed.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
    }
    return trimmed.split(',').map(s => s.trim()).filter(Boolean)
  }
  return []
}

export function normalizeTagsMap(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const tags: Record<string, string[]> = {}
  for (const [category, values] of Object.entries(raw)) {
    const key = category.trim()
    if (!key) continue
    tags[key] = normalizeStringArray(values)
  }
  return tags
}

export function parseNumericValue(raw: unknown): number | undefined {
  if (typeof raw === 'number') return isFinite(raw) ? raw : undefined
  if (raw === undefined || raw === null) return undefined
  const trimmed = String(raw).trim()
  if (!trimmed) return undefined
  const cleaned = trimmed.replace(/[^0-9.-]/g, '')
  if (!cleaned) return undefined
  const num = Number(cleaned)
  return isFinite(num) ? num : undefined
}

export function parseBooleanValue(raw: unknown): boolean | undefined {
  if (typeof raw === 'boolean') return raw
  if (raw === undefined || raw === null) return undefined
  const lower = String(raw).trim().toLowerCase()
  if (lower === 'true' || lower === '1') return true
  if (lower === 'false' || lower === '0') return false
  return undefined
}

type TradeStringKey =
  | 'pair'
  | 'direction'
  | 'market'
  | 'status'
  | 'beforeJournal'
  | 'duringJournal'
  | 'afterJournal'
  | 'reviewJournal'
  | 'tier'
  | 'mentalCategory'
  | 'tacticalCategory'
  | 'session'

type TradeNumberKey = 'entryPrice' | 'exitPrice' | 'size' | 'pnl' | 'risk' | 'rr' | 'mae' | 'mfe' | 'checklistScore'
type TradeArrayKey = 'beforePictures' | 'afterPictures' | 'checklistRulesChecked' | 'mentalGame' | 'tacticalSkill'

const STRING_FIELDS = CORE_TRADE_FIELDS
  .filter((f): f is CoreFieldDescriptor & { key: TradeStringKey } => f.kind === 'string' && f.key !== 'id')
  .map(f => f.key)

const NUMBER_FIELDS = CORE_TRADE_FIELDS
  .filter((f): f is CoreFieldDescriptor & { key: TradeNumberKey } => f.kind === 'number')
  .map(f => f.key)

const ARRAY_FIELDS = CORE_TRADE_FIELDS
  .filter((f): f is CoreFieldDescriptor & { key: TradeArrayKey } => f.kind === 'images' || f.kind === 'stringArray')
  .map(f => f.key)

/**
 * Normalize a canonical creation payload into a clean Trade record, stripping transient/unknown keys.
 */
export function buildCreatedTrade(input: NewTradeInput, id: string, now: Date = new Date()): Trade {
  const createdAt = normalizeDateValue(input.createdAt, 'timestamp') || now.toISOString()
  const date = normalizeDateValue(input.date, 'date') || createdAt.slice(0, 10)
  const exitDate = normalizeDateValue(input.exitDate, 'date')

  const trade: Trade = {
    id,
    createdAt,
    date,
    beforePictures: normalizeStringArray(input.beforePictures),
    afterPictures: normalizeStringArray(input.afterPictures),
    checklistRulesChecked: normalizeStringArray(input.checklistRulesChecked),
    mentalGame: normalizeStringArray(input.mentalGame),
    tacticalSkill: normalizeStringArray(input.tacticalSkill),
    tags: normalizeTagsMap(input.tags),
    customFields: {},
  }

  if (exitDate !== undefined) trade.exitDate = exitDate

  for (const field of STRING_FIELDS) {
    const val = input[field]
    if (val !== undefined && val !== null) {
      trade[field] = String(val)
    }
  }

  for (const field of NUMBER_FIELDS) {
    const num = parseNumericValue(input[field])
    if (num !== undefined) {
      trade[field] = num
    }
  }

  const rulesFollowed = parseBooleanValue(input.rulesFollowed)
  if (rulesFollowed !== undefined) {
    trade.rulesFollowed = rulesFollowed
  }

  return trade
}

/**
 * Merge a partial TradePatch onto an existing canonical Trade without wiping omitted fields
 * or letting transient/unknown keys leak into the record.
 */
export function applyTradePatch(existing: Trade, patch: TradePatch): Trade {
  const next: Trade = {
    ...existing,
    beforePictures: [...existing.beforePictures],
    afterPictures: [...existing.afterPictures],
    checklistRulesChecked: [...existing.checklistRulesChecked],
    mentalGame: [...existing.mentalGame],
    tacticalSkill: [...existing.tacticalSkill],
    tags: structuredClone(existing.tags),
    customFields: { ...existing.customFields },
  }

  if (patch.createdAt !== undefined) {
    const normalizedCreated = normalizeDateValue(patch.createdAt, 'timestamp')
    if (normalizedCreated) next.createdAt = normalizedCreated
  }

  if (patch.date !== undefined) {
    const normalizedDate = normalizeDateValue(patch.date, 'date')
    if (normalizedDate !== undefined) next.date = normalizedDate
    else delete next.date
  }

  if (patch.exitDate !== undefined) {
    const normalizedExit = normalizeDateValue(patch.exitDate, 'date')
    if (normalizedExit !== undefined) next.exitDate = normalizedExit
    else delete next.exitDate
  }

  for (const field of STRING_FIELDS) {
    if (patch[field] !== undefined) {
      if (patch[field] === null) delete next[field]
      else next[field] = String(patch[field])
    }
  }

  for (const field of NUMBER_FIELDS) {
    if (patch[field] !== undefined) {
      const parsed = parseNumericValue(patch[field])
      if (parsed !== undefined) next[field] = parsed
      else delete next[field]
    }
  }

  if (patch.rulesFollowed !== undefined) {
    const parsedBool = parseBooleanValue(patch.rulesFollowed)
    if (parsedBool !== undefined) next.rulesFollowed = parsedBool
    else delete next.rulesFollowed
  }

  for (const field of ARRAY_FIELDS) {
    if (patch[field] !== undefined) {
      next[field] = normalizeStringArray(patch[field])
    }
  }

  if (patch.tags !== undefined) {
    if (patch.tags === null) {
      next.tags = {}
    } else {
      next.tags = {
        ...next.tags,
        ...normalizeTagsMap(patch.tags),
      }
    }
  }

  return next
}
