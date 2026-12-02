import { defineEventHandler, createError } from 'h3'
import { getHistoricalHighLow } from '~/server/utils/marketData'
import type { Trade, TradePatch } from '~/types'

export default defineEventHandler(async (event) => {
  try {
    const cookieHeader = event?.node?.req?.headers?.cookie
    const fetchOptions = cookieHeader ? { headers: { cookie: cookieHeader } } : undefined
    const trades = fetchOptions ? await $fetch<Trade[]>('/api/trades', fetchOptions) : await $fetch<Trade[]>('/api/trades')

    const toBackfill = trades.filter(t => {
      const status = String(t.status || '').toLowerCase()
      const hasDates = Boolean(t.date && t.exitDate)
      const hasEntryPrice = t.entryPrice !== undefined && !isNaN(t.entryPrice)
      const isMissingMetrics = t.mae === undefined || t.mfe === undefined

      return status === 'closed' && hasDates && hasEntryPrice && isMissingMetrics
    })

    if (toBackfill.length === 0) {
      return { success: true, processed: 0, message: 'No trades need backfilling.' }
    }

    const updates: Array<{ id: string } & TradePatch> = []

    for (const trade of toBackfill) {
      try {
        const pair = trade.pair || ''
        const start = trade.date || ''
        const end = trade.exitDate || ''
        const entryPrice = Number(trade.entryPrice)
        const direction = String(trade.direction || '').toLowerCase()

        if (!pair || !start || !end || isNaN(entryPrice)) continue

        const { high, low } = await getHistoricalHighLow(pair, start, end)

        let mae = 0
        let mfe = 0

        if (direction === 'long' || direction === 'buy') {
          mae = Math.max(0, entryPrice - low)
          mfe = Math.max(0, high - entryPrice)
        } else if (direction === 'short' || direction === 'sell') {
          mae = Math.max(0, high - entryPrice)
          mfe = Math.max(0, entryPrice - low)
        }

        updates.push({
          id: trade.id,
          mae: Number(mae.toFixed(2)),
          mfe: Number(mfe.toFixed(2)),
        })
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unknown error'
        console.error(`[Backfill] Error processing trade ${trade.id}:`, msg)
      }
    }

    if (updates.length > 0) {
      await $fetch('/api/trades/batch', {
        method: 'PUT',
        body: updates,
        ...(fetchOptions || {}),
      })
    }

    return {
      success: true,
      processed: updates.length,
      totalFound: toBackfill.length,
    }
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Unknown error'
    console.error('[Backfill API] Global Error:', msg)
    throw createError({
      statusCode: 500,
      statusMessage: `Backfill failed: ${msg}`,
    })
  }
})
