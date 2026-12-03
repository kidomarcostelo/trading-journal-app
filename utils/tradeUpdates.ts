import type { Trade, TradePatch } from '~/types'

/**
 * Shared Tailwind badge color classes for positive, negative, or neutral Trade PnL.
 */
export function getPnLClass(trade: Partial<Trade>, variant: 'card' | 'modal' = 'card'): string {
  const val = Number(trade.pnl ?? 0)
  if (variant === 'modal') {
    if (val > 0) return 'text-emerald-400 border-emerald-500/20 bg-emerald-500/10'
    if (val < 0) return 'text-rose-400 border-rose-500/20 bg-rose-500/10'
    return 'text-terminal-text border-terminal-gray/50'
  }
  if (val > 0) return 'text-emerald-500 bg-emerald-500/10 border-emerald-500/20'
  if (val < 0) return 'text-rose-500 bg-rose-500/10 border-rose-500/20'
  return 'text-terminal-text bg-terminal-gray/20 border-terminal-gray/50'
}

/**
 * Derive automatic side-effects on partial trade updates (e.g. populating canonical YYYY-MM-DD exitDate).
 */
export function processTradeUpdate(currentTrade: Partial<Trade>, fieldsToUpdate: TradePatch): TradePatch {
  const result: TradePatch = { ...fieldsToUpdate }

  if (result.status !== undefined && result.status !== null) {
    const newStatus = String(result.status).toLowerCase()
    const oldStatus = String(currentTrade.status || '').toLowerCase()

    if (newStatus !== oldStatus && newStatus !== 'open' && result.exitDate === undefined) {
      const now = new Date()
      const yyyy = now.getFullYear()
      const mm = String(now.getMonth() + 1).padStart(2, '0')
      const dd = String(now.getDate()).padStart(2, '0')
      result.exitDate = `${yyyy}-${mm}-${dd}`
    }
  }

  return result
}
