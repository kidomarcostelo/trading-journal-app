import { computed, ref, type Ref } from 'vue'
import type { Trade } from '../types'

export type FilterPeriod = 'week' | 'month' | 'last-week' | 'last-month' | 'all' | 'custom'
export type SortField = 'Status' | 'Date' | 'Pair'
export type SortDir = 'asc' | 'desc'

function parseCalendarDate(val: string | undefined): Date | null {
  if (!val) return null
  const dayOnly = val.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (dayOnly) {
    return new Date(Number(dayOnly[1]), Number(dayOnly[2]) - 1, Number(dayOnly[3]))
  }
  const d = new Date(val)
  return isNaN(d.getTime()) ? null : d
}

export const useTrades = (trades: Ref<Trade[]>) => {
  const filterPeriod = ref<FilterPeriod>('all')
  const startDate = ref<string>('')
  const endDate = ref<string>('')
  const sortBy = ref<SortField>('Date')
  const sortDir = ref<SortDir>('desc')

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
    filteredTrades,
  }
}
