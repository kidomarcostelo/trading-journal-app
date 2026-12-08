import crypto from 'node:crypto'
import type { NewTradeInput, Trade, TradePatch } from '~/types'
import { deleteRow, getColumnLetter } from '../utils/googleSheets'
import type { TradeStorageAdapter } from './tradeRepository'
import {
  applyTradePatch,
  buildCreatedTrade,
  CORE_TRADE_FIELDS,
  DuplicateTradeIdError,
  normalizeDateValue,
  normalizeStringArray,
  parseBooleanValue,
  parseNumericValue,
  TradeNotFoundError,
  type CoreFieldDescriptor,
} from './tradeSchema'

export interface SheetsClient {
  spreadsheets: {
    get(params: { spreadsheetId: string }): Promise<{
      data: {
        properties?: { title?: string | null } | null
        sheets?: Array<{ properties?: { title?: string | null; sheetId?: number | null } | null }> | null
      }
    }>
    create?(params: {
      requestBody: { properties: { title: string } }
    }): Promise<{
      data: {
        spreadsheetId?: string | null
        properties?: { title?: string | null } | null
        sheets?: Array<{ properties?: { title?: string | null; sheetId?: number | null } | null }> | null
      }
    }>
    batchUpdate(params: {
      spreadsheetId: string
      requestBody: {
        requests: Array<{
          deleteDimension?: {
            range: { sheetId: number | null | undefined; dimension: string; startIndex: number; endIndex: number }
          }
          addSheet?: {
            properties: { title: string }
          }
        }>
      }
    }): Promise<unknown>
    values: {
      get(params: {
        spreadsheetId: string
        range: string
        valueRenderOption?: string
        majorDimension?: string
      }): Promise<{ data: { values?: unknown[][] | null } }>
      clear?(params: {
        spreadsheetId: string
        range: string
      }): Promise<unknown>
      update(params: {
        spreadsheetId: string
        range: string
        valueInputOption: string
        requestBody: { majorDimension?: string; values: string[][] }
      }): Promise<unknown>
      batchUpdate(params: {
        spreadsheetId: string
        requestBody: { valueInputOption: string; data: Array<{ range: string; values: string[][] }> }
      }): Promise<unknown>
      append(params: {
        spreadsheetId: string
        range: string
        valueInputOption: string
        requestBody: { values: string[][] }
      }): Promise<unknown>
    }
  }
}

export interface GoogleSheetsTradeAdapterOptions {
  client: SheetsClient
  spreadsheetId: string
  writable?: boolean
  getTagCategories?: () => Promise<string[]>
}

interface ColumnMapping {
  index: number
  header: string
  coreField?: CoreFieldDescriptor
  aliasRank: number
  tagCategory?: string
}

function parseImageCell(raw: string | undefined): string[] {
  if (!raw) return []
  const trimmed = raw.trim()
  if (!trimmed) return []

  if (trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        return normalizeStringArray(parsed)
      }
    } catch {
      // Fall through to line/formula parsing
    }
  }

  const extractFormulaOrRaw = (entry: string): string => {
    const match = entry.match(/^=IMAGE\(\s*"([^"]+)"/i)
    return match ? match[1].trim() : entry.trim()
  }

  if (trimmed.includes('\n')) {
    return trimmed
      .split(/\r?\n/)
      .map(extractFormulaOrRaw)
      .filter(Boolean)
  }

  // Split comma-separated URLs/formulas without breaking URL path params like w_400,h_300
  return trimmed
    .split(/,\s*(?=https?:\/\/|=IMAGE\(|\/)/i)
    .map(extractFormulaOrRaw)
    .filter(Boolean)
}

function isMissingSheetRangeError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const record = err as { message?: unknown; code?: unknown; status?: unknown; statusCode?: unknown }
  const code = record.code ?? record.status ?? record.statusCode
  const message = typeof record.message === 'string' ? record.message : ''
  return code === 400 || message.includes('Unable to parse range')
}

function findCoreMatch(header: string): { descriptor: CoreFieldDescriptor; rank: number } | null {
  const normalized = header.trim().toLowerCase()
  for (const descriptor of CORE_TRADE_FIELDS) {
    const rank = descriptor.aliases.indexOf(normalized)
    if (rank !== -1) {
      return { descriptor, rank }
    }
  }
  return null
}

/**
 * Google Sheets storage adapter translating Master rows and Chips tag categories
 * to and from canonical Trade records.
 */
export class GoogleSheetsTradeAdapter implements TradeStorageAdapter {
  private readonly client: SheetsClient
  private readonly spreadsheetId: string
  private readonly writable: boolean
  private readonly customGetTagCategories?: () => Promise<string[]>

  constructor(options: GoogleSheetsTradeAdapterOptions) {
    this.client = options.client
    this.spreadsheetId = options.spreadsheetId
    this.writable = options.writable ?? true
    this.customGetTagCategories = options.getTagCategories
  }

  private assertWritable(): void {
    if (!this.writable) {
      throw Object.assign(new Error('GoogleSheetsTradeAdapter is read-only.'), { statusCode: 403 })
    }
  }

  private async fetchMasterAndCategories(): Promise<{ rows: unknown[][]; tagCategories: string[] }> {
    const [masterRes, tagCategories] = await Promise.all([
      this.client.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetId,
        range: 'Master!A:ZZ',
        valueRenderOption: 'FORMULA',
      }),
      this.loadTagCategories(),
    ])
    return {
      rows: masterRes.data.values || [],
      tagCategories,
    }
  }

  private buildTagCategoryLookup(tagCategories: string[]): Map<string, string> {
    const byLower = new Map<string, string>()
    for (const cat of tagCategories) {
      const trimmed = cat.trim()
      if (trimmed) byLower.set(trimmed.toLowerCase(), trimmed)
    }
    return byLower
  }

  private findMaxNumericId(dataRows: unknown[][], idColIndex: number): number {
    let maxId = 0
    for (const row of dataRows) {
      const parsed = parseInt(String(row[idColIndex] ?? '').trim(), 10)
      if (!isNaN(parsed) && parsed > maxId) {
        maxId = parsed
      }
    }
    return maxId
  }

  private async loadTagCategories(): Promise<string[]> {
    if (this.customGetTagCategories) {
      return this.customGetTagCategories()
    }
    try {
      const res = await this.client.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetId,
        range: 'Chips!1:1',
      })
      const headers = res.data.values?.[0] || []
      return headers.map(h => String(h ?? '').trim()).filter(Boolean)
    } catch (err) {
      if (isMissingSheetRangeError(err)) {
        return []
      }
      throw err
    }
  }

  private buildColumnMappings(headers: string[], tagCategories: string[]): ColumnMapping[] {
    const tagByLower = this.buildTagCategoryLookup(tagCategories)

    return headers.map((header, index) => {
      const coreMatch = findCoreMatch(header)
      if (coreMatch) {
        return {
          index,
          header,
          coreField: coreMatch.descriptor,
          aliasRank: coreMatch.rank,
        }
      }

      const tagCategory = tagByLower.get(header.trim().toLowerCase())
      return {
        index,
        header,
        aliasRank: Number.MAX_SAFE_INTEGER,
        tagCategory,
      }
    })
  }

  private mapRowToTrade(row: unknown[], mappings: ColumnMapping[], fallbackId: string): Trade {
    const trade: Trade = {
      id: fallbackId,
      createdAt: '',
      beforePictures: [],
      afterPictures: [],
      checklistRulesChecked: [],
      mentalGame: [],
      tacticalSkill: [],
      tags: {},
      customFields: {},
    }

    // Track lowest aliasRank seen per core field so higher-priority headers win over legacy aliases
    const bestCoreRank = new Map<CoreFieldDescriptor['key'], number>()

    for (const col of mappings) {
      if (!col.header.trim()) continue
      const raw = row[col.index]
      const strVal = raw !== undefined && raw !== null ? String(raw) : ''

      if (col.coreField) {
        const key = col.coreField.key
        const prevRank = bestCoreRank.get(key)
        if (prevRank !== undefined && col.aliasRank > prevRank) {
          continue
        }

        const parsed = this.parseCoreCell(col.coreField, strVal)
        if (parsed === undefined) continue

        bestCoreRank.set(key, col.aliasRank)
        Object.assign(trade, { [key]: parsed })
        continue
      }

      if (col.tagCategory) {
        trade.tags[col.tagCategory] = normalizeStringArray(strVal)
        continue
      }

      if (strVal.trim() !== '') {
        trade.customFields[col.header] = strVal
      }
    }

    if (!trade.createdAt) {
      trade.createdAt = trade.date ? normalizeDateValue(trade.date, 'timestamp') || '' : ''
    }

    return trade
  }

  private parseCoreCell(field: CoreFieldDescriptor, raw: string): unknown {
    if (raw.trim() === '') return undefined
    switch (field.kind) {
      case 'images':
        return parseImageCell(raw)
      case 'stringArray':
        return normalizeStringArray(raw)
      case 'string':
        return field.key === 'id' ? raw.trim() : raw
      case 'number':
        return parseNumericValue(raw)
      case 'boolean':
        return parseBooleanValue(raw)
      case 'date':
        return normalizeDateValue(raw, 'date')
      case 'timestamp':
        return normalizeDateValue(raw, 'timestamp')
    }
  }

  async list(): Promise<Trade[]> {
    const { rows, tagCategories } = await this.fetchMasterAndCategories()
    if (rows.length <= 1) return []

    const headers = rows[0].map(h => String(h ?? ''))
    const dataRows = rows.slice(1)
    const mappings = this.buildColumnMappings(headers, tagCategories)
    const idMapping = this.findPrimaryIdMapping(mappings)

    let maxNumericId = idMapping ? this.findMaxNumericId(dataRows, idMapping.index) : 0

    const idBackfills: Array<{ range: string; values: string[][] }> = []
    const trades: Trade[] = []

    for (let rowIndex = 0; rowIndex < dataRows.length; rowIndex++) {
      const row = dataRows[rowIndex]
      const hasAnyValue = row.some(cell => String(cell ?? '').trim() !== '')
      if (!hasAnyValue) continue

      let assignedId = `row-${rowIndex}`
      if (this.writable && idMapping) {
        const rawId = String(row[idMapping.index] ?? '').trim()
        if (!rawId) {
          assignedId = String(++maxNumericId)
          const colLetter = getColumnLetter(idMapping.index)
          idBackfills.push({
            range: `Master!${colLetter}${rowIndex + 2}`,
            values: [[assignedId]],
          })
        } else {
          assignedId = rawId
        }
      }

      const trade = this.mapRowToTrade(row, mappings, assignedId)
      if (!trade.id) trade.id = assignedId
      trades.push(trade)
    }

    if (idBackfills.length > 0) {
      await this.client.spreadsheets.values.batchUpdate({
        spreadsheetId: this.spreadsheetId,
        requestBody: {
          valueInputOption: 'USER_ENTERED',
          data: idBackfills,
        },
      })
    }

    return trades
  }

  private findPrimaryIdMapping(mappings: ColumnMapping[]): ColumnMapping | undefined {
    return mappings
      .filter(m => m.coreField?.key === 'id')
      .sort((a, b) => a.aliasRank - b.aliasRank)[0]
  }

  private findPrimaryColumnByKey(mappings: ColumnMapping[]): Map<CoreFieldDescriptor['key'], ColumnMapping> {
    const primary = new Map<CoreFieldDescriptor['key'], ColumnMapping>()
    for (const col of mappings) {
      if (!col.coreField) continue
      const existing = primary.get(col.coreField.key)
      if (!existing || col.aliasRank < existing.aliasRank) {
        primary.set(col.coreField.key, col)
      }
    }
    return primary
  }

  private filterConfiguredTags(tags: Record<string, string[]>, tagCategories: string[]): Record<string, string[]> {
    const allowedByLower = this.buildTagCategoryLookup(tagCategories)
    const filtered: Record<string, string[]> = {}
    for (const [key, values] of Object.entries(tags)) {
      const canonicalCat = allowedByLower.get(key.trim().toLowerCase())
      if (canonicalCat) {
        filtered[canonicalCat] = values
      }
    }
    return filtered
  }

  private formatSheetsDate(value: string): string {
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/)
    if (match) {
      return `${match[2]}/${match[3]}/${match[1]}`
    }
    return value
  }

  private formatCoreCell(field: CoreFieldDescriptor, value: unknown): string {
    if (value === undefined || value === null) return ''
    switch (field.kind) {
      case 'images':
        return Array.isArray(value) ? value.map(u => String(u).trim()).filter(Boolean).join('\n') : ''
      case 'stringArray':
        return Array.isArray(value) && value.length > 0 ? JSON.stringify(value) : ''
      case 'date':
        return this.formatSheetsDate(String(value))
      case 'timestamp':
        return String(value)
      case 'boolean':
        return value ? 'TRUE' : 'FALSE'
      case 'number':
      case 'string':
        return String(value)
    }
  }

  private serializeTradeToRow(
    trade: Trade,
    existingRow: unknown[],
    mappings: ColumnMapping[]
  ): string[] {
    const primaryByCore = this.findPrimaryColumnByKey(mappings)

    return mappings.map((col, idx) => {
      if (col.coreField) {
        const primary = primaryByCore.get(col.coreField.key)
        if (primary && primary.index !== col.index) {
          return String(existingRow[idx] ?? '')
        }
        return this.formatCoreCell(col.coreField, trade[col.coreField.key])
      }

      if (col.tagCategory) {
        if (Object.prototype.hasOwnProperty.call(trade.tags, col.tagCategory)) {
          const arr = trade.tags[col.tagCategory]
          return arr && arr.length > 0 ? JSON.stringify(arr) : ''
        }
        return String(existingRow[idx] ?? '')
      }

      if (Object.prototype.hasOwnProperty.call(trade.customFields, col.header)) {
        return trade.customFields[col.header]
      }
      return String(existingRow[idx] ?? '')
    })
  }

  private async ensureMissingHeaders(
    headers: string[],
    mappings: ColumnMapping[],
    tagCategories: string[],
    desiredCoreKeys: Set<CoreFieldDescriptor['key']>,
    desiredTagKeys: Set<string>
  ): Promise<{ headers: string[]; mappings: ColumnMapping[] }> {
    const primaryByCore = this.findPrimaryColumnByKey(mappings)
    const existingTagLower = new Set(
      mappings.filter(m => m.tagCategory).map(m => m.tagCategory!.toLowerCase())
    )
    const allowedTagByLower = this.buildTagCategoryLookup(tagCategories)

    const missingHeaders: string[] = []

    for (const descriptor of CORE_TRADE_FIELDS) {
      if (desiredCoreKeys.has(descriptor.key) && !primaryByCore.has(descriptor.key)) {
        missingHeaders.push(descriptor.canonicalHeader)
      }
    }

    for (const tagKey of desiredTagKeys) {
      const lower = tagKey.trim().toLowerCase()
      const canonicalTag = allowedTagByLower.get(lower)
      if (canonicalTag && !existingTagLower.has(lower)) {
        existingTagLower.add(lower)
        missingHeaders.push(canonicalTag)
      }
    }

    if (missingHeaders.length === 0) {
      return { headers, mappings }
    }

    const updatedHeaders = [...headers, ...missingHeaders]
    const range = `Master!A1:${getColumnLetter(updatedHeaders.length - 1)}1`
    await this.client.spreadsheets.values.update({
      spreadsheetId: this.spreadsheetId,
      range,
      valueInputOption: 'USER_ENTERED',
      requestBody: {
        values: [updatedHeaders],
      },
    })

    return {
      headers: updatedHeaders,
      mappings: this.buildColumnMappings(updatedHeaders, tagCategories),
    }
  }

  private collectDesiredKeysFromTrade(
    trade: TradePatch | Trade,
    coreKeys: Set<CoreFieldDescriptor['key']>,
    tagKeys: Set<string>
  ) {
    for (const descriptor of CORE_TRADE_FIELDS) {
      if (descriptor.key === 'id') {
        if ('id' in trade && trade.id !== undefined) {
          coreKeys.add('id')
        }
        continue
      }
      const val = trade[descriptor.key]
      if (val === undefined || val === null) continue
      if (Array.isArray(val) && val.length === 0) continue
      coreKeys.add(descriptor.key)
    }
    if (trade.tags) {
      for (const [tagKey, values] of Object.entries(trade.tags)) {
        if (values && values.length > 0) {
          tagKeys.add(tagKey)
        }
      }
    }
  }

  async create(input: NewTradeInput): Promise<Trade> {
    this.assertWritable()
    const { rows, tagCategories } = await this.fetchMasterAndCategories()

    const rawHeaders = rows[0]?.map(h => String(h ?? ''))
    if (!rawHeaders || rawHeaders.length === 0) {
      throw new Error('Master sheet has no headers. Cannot append trade.')
    }

    const dataRows = rows.slice(1)
    const initialMappings = this.buildColumnMappings(rawHeaders, tagCategories)
    const idMapping = this.findPrimaryIdMapping(initialMappings)

    const requestedId = input.id !== undefined ? String(input.id).trim() : ''
    let nextId: string
    if (requestedId) {
      if (idMapping) {
        const duplicate = dataRows.some(row => String(row[idMapping.index] ?? '').trim() === requestedId)
        if (duplicate) {
          throw new DuplicateTradeIdError(requestedId)
        }
      }
      nextId = requestedId
    } else if (idMapping) {
      nextId = String(this.findMaxNumericId(dataRows, idMapping.index) + 1)
    } else {
      nextId = crypto.randomUUID()
    }

    const created = buildCreatedTrade(input, nextId)
    created.tags = this.filterConfiguredTags(created.tags, tagCategories)

    const desiredCoreKeys = new Set<CoreFieldDescriptor['key']>(['id', 'createdAt', 'date'])
    const desiredTagKeys = new Set<string>()
    this.collectDesiredKeysFromTrade(created, desiredCoreKeys, desiredTagKeys)

    const { mappings } = await this.ensureMissingHeaders(
      rawHeaders,
      initialMappings,
      tagCategories,
      desiredCoreKeys,
      desiredTagKeys
    )

    const rowValues = this.serializeTradeToRow(created, [], mappings)
    await this.client.spreadsheets.values.append({
      spreadsheetId: this.spreadsheetId,
      range: 'Master!A:A',
      valueInputOption: 'USER_ENTERED',
      requestBody: {
        values: [rowValues],
      },
    })

    return created
  }

  async update(id: string, patch: TradePatch): Promise<Trade> {
    const [updated] = await this.updateMany([{ id, ...patch }])
    return updated
  }

  async updateMany(patches: Array<{ id: string } & TradePatch>): Promise<Trade[]> {
    this.assertWritable()
    if (patches.length === 0) return []

    const { rows, tagCategories } = await this.fetchMasterAndCategories()
    if (rows.length === 0) {
      throw new TradeNotFoundError(patches[0].id)
    }

    const rawHeaders = rows[0].map(h => String(h ?? ''))
    const dataRows = rows.slice(1)
    const initialMappings = this.buildColumnMappings(rawHeaders, tagCategories)
    const idMapping = this.findPrimaryIdMapping(initialMappings)

    if (!idMapping) {
      throw new TradeNotFoundError(patches[0].id)
    }

    const rowById = new Map<string, { sheetRowNumber: number; rawRow: unknown[] }>()
    for (let i = 0; i < dataRows.length; i++) {
      const rowId = String(dataRows[i][idMapping.index] ?? '').trim()
      if (rowId) {
        rowById.set(rowId, { sheetRowNumber: i + 2, rawRow: dataRows[i] })
      }
    }

    const desiredCoreKeys = new Set<CoreFieldDescriptor['key']>()
    const desiredTagKeys = new Set<string>()
    const prepared: Array<{ sheetRowNumber: number; rawRow: unknown[]; merged: Trade }> = []

    for (const { id, ...rawPatch } of patches) {
      const trimmedId = String(id).trim()
      const entry = rowById.get(trimmedId)
      if (!entry) {
        throw new TradeNotFoundError(trimmedId)
      }

      const stored = this.mapRowToTrade(entry.rawRow, initialMappings, trimmedId)
      const filteredPatch: TradePatch = {
        ...rawPatch,
        tags: rawPatch.tags ? this.filterConfiguredTags(rawPatch.tags, tagCategories) : rawPatch.tags,
      }
      const merged = applyTradePatch(stored, filteredPatch)
      this.collectDesiredKeysFromTrade(filteredPatch, desiredCoreKeys, desiredTagKeys)
      prepared.push({ sheetRowNumber: entry.sheetRowNumber, rawRow: entry.rawRow, merged })
    }

    const { headers, mappings } = await this.ensureMissingHeaders(
      rawHeaders,
      initialMappings,
      tagCategories,
      desiredCoreKeys,
      desiredTagKeys
    )

    const endColLetter = getColumnLetter(headers.length - 1)
    const batchData = prepared.map(item => ({
      range: `Master!A${item.sheetRowNumber}:${endColLetter}${item.sheetRowNumber}`,
      values: [this.serializeTradeToRow(item.merged, item.rawRow, mappings)],
    }))

    await this.client.spreadsheets.values.batchUpdate({
      spreadsheetId: this.spreadsheetId,
      requestBody: {
        valueInputOption: 'USER_ENTERED',
        data: batchData,
      },
    })

    return prepared.map(item => item.merged)
  }

  async delete(id: string): Promise<void> {
    this.assertWritable()
    const headerRes = await this.client.spreadsheets.values.get({
      spreadsheetId: this.spreadsheetId,
      range: 'Master!1:1',
    })
    const headers = (headerRes.data.values?.[0] || []).map(h => String(h ?? ''))
    const idMapping = this.findPrimaryIdMapping(this.buildColumnMappings(headers, []))

    if (!idMapping) {
      throw new TradeNotFoundError(id)
    }

    const colLetter = getColumnLetter(idMapping.index)
    const idColRes = await this.client.spreadsheets.values.get({
      spreadsheetId: this.spreadsheetId,
      range: `Master!${colLetter}:${colLetter}`,
    })
    const rows = idColRes.data.values || []
    const targetId = String(id).trim()

    // Preserve row alignment across blank ID cells ([]) rather than flattening; row 0 is header row 1
    const matchIndex = rows.findIndex((row, idx) => idx > 0 && String(row[0] ?? '').trim() === targetId)
    if (matchIndex === -1) {
      throw new TradeNotFoundError(id)
    }

    await deleteRow(this.client, this.spreadsheetId, matchIndex + 1)
  }
}
