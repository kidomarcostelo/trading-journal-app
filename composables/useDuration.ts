export const useDuration = () => {
  const parseDate = (val: unknown): Date | null => {
    if (!val) return null
    if (val instanceof Date) return isNaN(val.getTime()) ? null : val

    if (typeof val === 'number' && isFinite(val)) {
      const d = new Date(val)
      return isNaN(d.getTime()) ? null : d
    }

    const d = new Date(String(val))
    return isNaN(d.getTime()) ? null : d
  }

  const formatDuration = (ms: number): string => {
    const hours = Math.floor(ms / (1000 * 60 * 60))
    const days = Math.floor(hours / 24)
    const remainingHours = hours % 24
    return `${days}d ${remainingHours}h`
  }

  const getDuration = (start: string | number | undefined, end: string | number | undefined, status?: string): string => {
    const startDate = parseDate(start)
    if (!startDate) return '--'

    const endDate = status === 'Open' ? new Date() : parseDate(end)
    if (!endDate) return '--'

    const diff = endDate.getTime() - startDate.getTime()
    if (diff < 0) return '0d 0h'

    return formatDuration(diff)
  }

  return {
    getDuration,
    formatDuration,
  }
}
