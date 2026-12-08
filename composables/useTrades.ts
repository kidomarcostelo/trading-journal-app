import { computed, ref, type Ref } from 'vue'
import type { Trade } from '../types'

export type FilterPeriod = 'week' | 'month' | 'last-week' | 'last-month' | 'all' | 'custom'
export type SortField = 'Status' | 'Date' | 'Pair'
export type SortDir = 'asc' | 'desc'
export type ChipMatchMode = 'AND' | 'OR'
export type ChipFilterSelection = Record<string, string[]>

function parseCalendarDate(val?: string): Date | null {
  if (!val) return null
  const dayOnly = val.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (dayOnly) {
    return new Date(Number(dayOnly[1]), Number(dayOnly[2]) - 1, Number(dayOnly[3]))
  }
  const d = new Date(val)
  return isNaN(d.getTime()) ? null : d
}

function normalizeSelectedChipEntries(selection: ChipFilterSelection): (readonly [string, string])[] {
  const entries: (readonly [string, string])[] = []
  for (const [category, values] of Object.entries(selection)) {
    for (const rawValue of values || []) {
      const normalized = String(rawValue || '').trim().toLowerCase()
      if (normalized) {
        entries.push([category, normalized] as const)
      }
    }
  }
  return entries
}

function hasTradeChip(trade: Trade, category: string, normalizedValue: string): boolean {
  const values = trade.tags?.[category]
  if (!Array.isArray(values)) return false
  return values.some(tag => String(tag || '').trim().toLowerCase() === normalizedValue)
}

export function matchesSelectedChips(
  trade: Trade,
  selection: ChipFilterSelection,
  mode: ChipMatchMode
): boolean {
  const selectedEntries = normalizeSelectedChipEntries(selection)
  if (selectedEntries.length === 0) return true

  if (mode === 'OR') {
    return selectedEntries.some(([category, value]) => hasTradeChip(trade, category, value))
  }
  return selectedEntries.every(([category, value]) => hasTradeChip(trade, category, value))
}

export const useTrades = (trades: Ref<Trade[]>) => {
  const filterPeriod = ref<FilterPeriod>('all')
  const startDate = ref<string>('')
  const endDate = ref<string>('')
  const sortBy = ref<SortField>('Date')
  const sortDir = ref<SortDir>('desc')
  const selectedChips = ref<ChipFilterSelection>({})
  const chipMatchMode = ref<ChipMatchMode>('AND')

  const activeChipCount = computed(() => normalizeSelectedChipEntries(selectedChips.value).length)

  const toggleChipFilter = (category: string, value: string) => {
    const trimmedCategory = category.trim()
    const trimmedValue = value.trim()
    if (!trimmedCategory || !trimmedValue) return

    const current = selectedChips.value[trimmedCategory] || []
    const exists = current.includes(trimmedValue)
    const nextValues = exists
      ? current.filter(item => item !== trimmedValue)
      : [...current, trimmedValue]

    const nextSelection: ChipFilterSelection = { ...selectedChips.value }
    if (nextValues.length === 0) {
      delete nextSelection[trimmedCategory]
    } else {
      nextSelection[trimmedCategory] = nextValues
    }
    selectedChips.value = nextSelection
  }

  const clearChipFilters = () => {
    selectedChips.value = {}
  }

  const customRangeLabel = computed(() => {
    if (!startDate.value) return 'Custom Range'
    if (!endDate.value) return `${startDate.value} - ...`
    return `${startDate.value} to ${endDate.value}`
  })

  const filteredTrades = computed(() => {
    let result = [...trades.value]

    const getTradeDate = (t: Trade): Date | null => parseCalendarDate(t.date || t.createdAt)

    if (filterPeriod.value !== 'all') {
      const now = new Date()
      const startOfThisWeek = new Date(now)
      startOfThisWeek.setDate(now.getDate() - now.getDay())
      startOfThisWeek.setHours(0, 0, 0, 0)

      result = result.filter(t => {
        const tDate = getTradeDate(t)
        if (!tDate) return false

        if (filterPeriod.value === 'week') {
          return tDate >= startOfThisWeek
        }

        if (filterPeriod.value === 'last-week') {
          const startOfLastWeek = new Date(startOfThisWeek)
          startOfLastWeek.setDate(startOfLastWeek.getDate() - 7)
          return tDate >= startOfLastWeek && tDate < startOfThisWeek
        }

        if (filterPeriod.value === 'month') {
          return tDate.getMonth() === now.getMonth() && tDate.getFullYear() === now.getFullYear()
        }

        if (filterPeriod.value === 'last-month') {
          const lastMonthDate = new Date(now)
          lastMonthDate.setDate(1)
          lastMonthDate.setMonth(now.getMonth() - 1)
          return tDate.getMonth() === lastMonthDate.getMonth() && tDate.getFullYear() === lastMonthDate.getFullYear()
        }

        if (filterPeriod.value === 'custom') {
          const start = parseCalendarDate(startDate.value)
          const end = parseCalendarDate(endDate.value)

          if (start) {
            start.setHours(0, 0, 0, 0)
            if (tDate < start) return false
          }
          if (end) {
            end.setHours(23, 59, 59, 999)
            if (tDate > end) return false
          }
          return true
        }

        return true
      })
    }

    if (normalizeSelectedChipEntries(selectedChips.value).length > 0) {
      result = result.filter(t =>
        matchesSelectedChips(t, selectedChips.value, chipMatchMode.value)
      )
    }

    result.sort((a, b) => {
      let diff = 0

      if (sortBy.value === 'Status') {
        const order = { open: 0, closed: 1, cancelled: 2, missed: 3 }
        const aVal = order[String(a.status || '').toLowerCase() as keyof typeof order] ?? 99
        const bVal = order[String(b.status || '').toLowerCase() as keyof typeof order] ?? 99
        diff = aVal - bVal
      } else if (sortBy.value === 'Date') {
        const aDate = getTradeDate(a)?.getTime() || 0
        const bDate = getTradeDate(b)?.getTime() || 0
        diff = aDate - bDate
      } else if (sortBy.value === 'Pair') {
        diff = String(a.pair || '').localeCompare(String(b.pair || ''))
      }

      return sortDir.value === 'asc' ? diff : -diff
    })

    return result
  })

  return {
    filterPeriod,
    startDate,
    endDate,
    customRangeLabel,
    sortBy,
    sortDir,
    selectedChips,
    chipMatchMode,
    activeChipCount,
    toggleChipFilter,
    clearChipFilters,
    filteredTrades,
  }
}
