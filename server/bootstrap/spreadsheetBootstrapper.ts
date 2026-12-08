import { createError } from 'h3'
import type { Trade } from '~/types'
import type { SheetsClient } from '../repositories/googleSheetsTradeAdapter'
import { CORE_TRADE_FIELDS, type CoreFieldDescriptor } from '../repositories/tradeSchema'
import { DEFAULT_DEMO_CONFIGURATION } from '../../utils/journalConfiguration'
import { getMockTrades } from '../utils/mockData'
import {
  getGoogleHttpStatus,
  rethrowSessionError,
} from '../session/sessionContext'

export type BootstrapperSheetsClient = SheetsClient

export class InvalidSpreadsheetInputError extends Error {
  readonly statusCode = 400

  constructor(message = 'Provide a valid Google Sheets URL or spreadsheet ID.') {
    super(message)
    this.name = 'InvalidSpreadsheetInputError'
  }
}

export class PopulatedSheetConflictError extends Error {
  readonly statusCode = 409

  constructor(message = 'Spreadsheet Master tab already contains trade rows. Confirm overwrite to reinitialize.') {
    super(message)
    this.name = 'PopulatedSheetConflictError'
  }
}

export class SpreadsheetAccessError extends Error {
  readonly statusCode: 403 | 404

  constructor(statusCode: 403 | 404, message: string) {
    super(message)
    this.name = 'SpreadsheetAccessError'
    this.statusCode = statusCode
  }
}

export interface BootstrapResult {
  spreadsheetId: string
  title: string
  createdTabs: string[]
  seededTradesCount?: number
}

const REQUIRED_TABS = ['Master', 'Chips', 'Settings'] as const
const DEFAULT_TAG_HEADERS = DEFAULT_DEMO_CONFIGURATION.categories.map(category => category.id)

export const CANONICAL_MASTER_HEADERS: readonly string[] = [
  ...CORE_TRADE_FIELDS.map(field => field.canonicalHeader),
  ...DEFAULT_TAG_HEADERS,
]

const SHEETS_URL_REGEX = /^(?:https?:\/\/)?docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([a-zA-Z0-9-_]+)/i
const RAW_SPREADSHEET_ID_REGEX = /^[a-zA-Z0-9-_]{3,}$/

/**
 * Extract a Google Spreadsheet ID from a Sheets URL or validate a raw spreadsheet ID.
 */
export function extractSpreadsheetId(rawInput: string): string {
  const trimmed = rawInput.trim()
  if (!trimmed) {
    throw new InvalidSpreadsheetInputError('Google Sheets URL or spreadsheet ID is required.')
  }

  const sheetsUrlMatch = trimmed.match(SHEETS_URL_REGEX)
  if (sheetsUrlMatch?.[1] && RAW_SPREADSHEET_ID_REGEX.test(sheetsUrlMatch[1])) {
    return sheetsUrlMatch[1]
  }

  if (trimmed.includes('/') || /^https?:/i.test(trimmed)) {
    throw new InvalidSpreadsheetInputError('Invalid Google Sheets link. Expected a docs.google.com/spreadsheets/d/<id> URL.')
  }

  if (!RAW_SPREADSHEET_ID_REGEX.test(trimmed)) {
    throw new InvalidSpreadsheetInputError('Invalid spreadsheet ID format.')
  }

  return trimmed
}

function rethrowMappedSpreadsheetError(error: unknown): never {
  if (
    error instanceof InvalidSpreadsheetInputError ||
    error instanceof PopulatedSheetConflictError ||
    error instanceof SpreadsheetAccessError
  ) {
    throw error
  }

  const status = getGoogleHttpStatus(error)
  if (status === 403) {
    throw new SpreadsheetAccessError(403, 'Permission denied accessing that Google Spreadsheet with your Google account.')
  }
  if (status === 404) {
    throw new SpreadsheetAccessError(404, 'Google Spreadsheet not found. Check the link and your Drive permissions.')
  }
  throw error
}

export function buildDefaultChipsGrid(): string[][] {
  const categories = DEFAULT_DEMO_CONFIGURATION.categories
  const maxRows = Math.max(...categories.map(category => category.values.length), 0) + 1
  const grid: string[][] = Array.from({ length: maxRows }, () =>
    new Array<string>(categories.length).fill('')
  )

  categories.forEach((category, colIdx) => {
    grid[0][colIdx] = category.id
    category.values.forEach((value, valIdx) => {
      grid[valIdx + 1][colIdx] = value
    })
  })

  return grid
}

export function buildDefaultSettingsRows(): string[][] {
  return [
    ['Key', 'Value'],
    [
      'chip_layout',
      JSON.stringify({
        panels: DEFAULT_DEMO_CONFIGURATION.panels,
        visibleTradeFormChips: DEFAULT_DEMO_CONFIGURATION.visibleTradeFormChips,
      }),
    ],
    ['strategyChecklists', JSON.stringify(DEFAULT_DEMO_CONFIGURATION.strategyChecklists)],
  ]
}

function formatSeedDate(date?: string): string {
  const match = date?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return match ? `${match[2]}/${match[3]}/${match[1]}` : (date || '')
}

function serializeCoreFieldForSeed(trade: Trade, descriptor: CoreFieldDescriptor, rowNumber: number): string {
  if (descriptor.key === 'id') {
    return trade.id?.trim() || String(rowNumber)
  }

  const value = trade[descriptor.key]
  if (value === undefined || value === null) return ''

  switch (descriptor.kind) {
    case 'boolean':
      return value ? 'TRUE' : 'FALSE'
    case 'date':
      return formatSeedDate(typeof value === 'string' ? value : '')
    case 'images': {
      const items = Array.isArray(value) ? value.map(item => String(item).trim()).filter(Boolean) : []
      return items.join('\n')
    }
    case 'stringArray': {
      const items = Array.isArray(value) ? value.map(item => String(item).trim()).filter(Boolean) : []
      return items.length > 0 ? JSON.stringify(items) : ''
    }
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? String(value) : ''
    default:
      return String(value)
  }
}

function serializeCanonicalTradeRow(trade: Trade, rowNumber: number): string[] {
  const coreCells = CORE_TRADE_FIELDS.map(descriptor =>
    serializeCoreFieldForSeed(trade, descriptor, rowNumber)
  )
  const tagCells = DEFAULT_TAG_HEADERS.map(categoryId => {
    const values = trade.tags?.[categoryId]
    return values && values.length > 0 ? JSON.stringify(values) : ''
  })
  return [...coreCells, ...tagCells]
}

/**
 * Unifies spreadsheet validation, non-destructive attachment, 0-trade canonical schema
 * initialization, spreadsheet creation, and demo sample seeding.
 */
export class SpreadsheetBootstrapper {
  private async fetchMetadata(client: BootstrapperSheetsClient, spreadsheetId: string) {
    try {
      const response = await client.spreadsheets.get({ spreadsheetId })
      const title = response.data.properties?.title?.trim() || 'Trading Journal'
      const existingTabs = new Set(
        (response.data.sheets || [])
          .map(sheet => sheet.properties?.title?.trim() || '')
          .filter(Boolean)
      )
      return { title, existingTabs }
    } catch (error: unknown) {
      rethrowMappedSpreadsheetError(error)
    }
  }

  private async ensureTabs(
    client: BootstrapperSheetsClient,
    spreadsheetId: string,
    existingTabs: Set<string>,
    requiredTabs: readonly string[]
  ): Promise<string[]> {
    const missing = requiredTabs.filter(tab => !existingTabs.has(tab))
    if (missing.length === 0) return []

    try {
      await client.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
          requests: missing.map(title => ({ addSheet: { properties: { title } } })),
        },
      })
      return missing
    } catch (error: unknown) {
      rethrowMappedSpreadsheetError(error)
    }
  }

  private async writeTab(
    client: BootstrapperSheetsClient,
    spreadsheetId: string,
    tabName: string,
    values: string[][]
  ): Promise<void> {
    try {
      if (client.spreadsheets.values.clear) {
        await client.spreadsheets.values.clear({ spreadsheetId, range: tabName })
      }
      await client.spreadsheets.values.update({
        spreadsheetId,
        range: `${tabName}!A1`,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values },
      })
    } catch (error: unknown) {
      rethrowMappedSpreadsheetError(error)
    }
  }

  private async hasPopulatedMasterRows(
    client: BootstrapperSheetsClient,
    spreadsheetId: string
  ): Promise<boolean> {
    try {
      const response = await client.spreadsheets.values.get({
        spreadsheetId,
        range: 'Master!A:ZZ',
      })
      const rows = response.data.values || []
      return rows.slice(1).some(row => row.some(cell => String(cell ?? '').trim() !== ''))
    } catch (error: unknown) {
      rethrowMappedSpreadsheetError(error)
    }
  }

  async attachExisting(
    client: BootstrapperSheetsClient,
    rawInput: string
  ): Promise<BootstrapResult> {
    const spreadsheetId = extractSpreadsheetId(rawInput)
    const { title, existingTabs } = await this.fetchMetadata(client, spreadsheetId)
    const createdTabs = await this.ensureTabs(client, spreadsheetId, existingTabs, REQUIRED_TABS)

    if (createdTabs.includes('Master')) {
      await this.writeTab(client, spreadsheetId, 'Master', [[...CANONICAL_MASTER_HEADERS]])
    }
    if (createdTabs.includes('Chips')) {
      await this.writeTab(client, spreadsheetId, 'Chips', buildDefaultChipsGrid())
    }
    if (createdTabs.includes('Settings')) {
      await this.writeTab(client, spreadsheetId, 'Settings', buildDefaultSettingsRows())
    }

    return { spreadsheetId, title, createdTabs }
  }

  async initializeSchema(
    client: BootstrapperSheetsClient,
    rawInput: string,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<BootstrapResult> {
    const spreadsheetId = extractSpreadsheetId(rawInput)
    const { title, existingTabs } = await this.fetchMetadata(client, spreadsheetId)

    if (existingTabs.has('Master') && !options.forceOverwrite) {
      const populated = await this.hasPopulatedMasterRows(client, spreadsheetId)
      if (populated) {
        throw new PopulatedSheetConflictError()
      }
    }

    const createdTabs = await this.ensureTabs(client, spreadsheetId, existingTabs, REQUIRED_TABS)
    await this.writeTab(client, spreadsheetId, 'Master', [[...CANONICAL_MASTER_HEADERS]])
    await this.writeTab(client, spreadsheetId, 'Chips', buildDefaultChipsGrid())
    await this.writeTab(client, spreadsheetId, 'Settings', buildDefaultSettingsRows())

    return { spreadsheetId, title, createdTabs }
  }

  async createJournal(
    client: BootstrapperSheetsClient,
    title: string
  ): Promise<BootstrapResult> {
    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      throw new InvalidSpreadsheetInputError('Journal title is required.')
    }
    if (!client.spreadsheets.create) {
      throw new Error('Sheets client does not support creating spreadsheets.')
    }

    let createdId = ''
    try {
      const created = await client.spreadsheets.create({
        requestBody: { properties: { title: trimmedTitle } },
      })
      createdId = created.data.spreadsheetId?.trim() || ''
    } catch (error: unknown) {
      rethrowMappedSpreadsheetError(error)
    }

    if (!createdId) {
      throw new Error('Google Sheets API did not return a spreadsheet ID for the new Journal.')
    }

    const initialized = await this.initializeSchema(client, createdId, { forceOverwrite: true })
    return {
      ...initialized,
      title: trimmedTitle,
    }
  }

  async seedDemoData(
    client: BootstrapperSheetsClient,
    rawInput: string
  ): Promise<BootstrapResult> {
    const spreadsheetId = extractSpreadsheetId(rawInput)
    const { title, existingTabs } = await this.fetchMetadata(client, spreadsheetId)
    const createdTabs = await this.ensureTabs(client, spreadsheetId, existingTabs, REQUIRED_TABS)

    const mockTrades = getMockTrades()
    const rows = mockTrades.map((trade, idx) => serializeCanonicalTradeRow(trade, idx + 1))

    await this.writeTab(client, spreadsheetId, 'Master', [[...CANONICAL_MASTER_HEADERS], ...rows])
    await this.writeTab(client, spreadsheetId, 'Chips', buildDefaultChipsGrid())
    await this.writeTab(client, spreadsheetId, 'Settings', buildDefaultSettingsRows())

    return {
      spreadsheetId,
      title,
      createdTabs,
      seededTradesCount: mockTrades.length,
    }
  }
}

export const defaultSpreadsheetBootstrapper = new SpreadsheetBootstrapper()

export function isBootstrapDomainError(
  error: unknown
): error is InvalidSpreadsheetInputError | PopulatedSheetConflictError | SpreadsheetAccessError {
  return (
    error instanceof InvalidSpreadsheetInputError ||
    error instanceof PopulatedSheetConflictError ||
    error instanceof SpreadsheetAccessError
  )
}

export function rethrowBootstrapError(error: unknown, fallbackMessage: string): never {
  if (isBootstrapDomainError(error)) {
    throw createError({
      statusCode: error.statusCode,
      statusMessage: error.message,
    })
  }
  rethrowSessionError(error, fallbackMessage)
}
