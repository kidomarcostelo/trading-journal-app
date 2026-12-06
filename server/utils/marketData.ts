import YahooFinance from 'yahoo-finance2'

export interface HighLowResult {
  high: number
  low: number
}

export interface HistoricalBar {
  high: number
  low: number
}

export type HistoricalFetcher = (
  symbol: string,
  options: { period1: Date; period2: Date; interval: '1d' }
) => Promise<HistoricalBar[]>

export interface MarketDataAdapter {
  getHistoricalHighLow(
    symbol: string,
    startDate: string | Date,
    endDate: string | Date
  ): Promise<HighLowResult>
}

const FIAT_AND_SPOT_CURRENCIES = new Set([
  'USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD',
  'HKD', 'SGD', 'CNH', 'CNY', 'SEK', 'NOK', 'MXN', 'ZAR',
  'XAU', 'XAG',
])

const STABLECOIN_QUOTES = new Set(['USDT', 'USDC', 'BUSD', 'FDUSD'])

/**
 * Normalizes canonical journal pairs (e.g., BTC/USD, BTC/USDT, EUR/USD, AAPL)
 * into Yahoo Finance compatible ticker symbols.
 */
export function normalizeMarketSymbol(pair: string): string {
  const trimmed = String(pair || '').trim().toUpperCase()
  if (!trimmed) return ''

  if (trimmed.endsWith('=X') || trimmed.includes('-') || trimmed.startsWith('^')) {
    return trimmed
  }

  if (trimmed.includes('/')) {
    const [rawBase = '', rawQuote = ''] = trimmed.split('/')
    const base = rawBase.trim()
    const quote = rawQuote.trim()
    if (!base || !quote) return trimmed.replace('/', '')

    if (FIAT_AND_SPOT_CURRENCIES.has(base) && FIAT_AND_SPOT_CURRENCIES.has(quote)) {
      return `${base}${quote}=X`
    }

    if (quote === 'USD' || STABLECOIN_QUOTES.has(quote)) {
      return `${base}-USD`
    }

    return `${base}-${quote}`
  }

  const stableMatch = trimmed.match(/^([A-Z0-9]{2,10})(USDT|USDC|BUSD|FDUSD)$/)
  if (stableMatch) {
    return `${stableMatch[1]}-USD`
  }

  if (
    trimmed.length === 6 &&
    FIAT_AND_SPOT_CURRENCIES.has(trimmed.slice(0, 3)) &&
    FIAT_AND_SPOT_CURRENCIES.has(trimmed.slice(3))
  ) {
    return `${trimmed}=X`
  }

  return trimmed
}

function getDefaultHistoricalFetcher(): HistoricalFetcher {
  // yahoo-finance2 v3 exports the YahooFinance class; support mocked object exports in tests cleanly.
  if ('historical' in YahooFinance) {
    const candidate = YahooFinance as { historical?: HistoricalFetcher }
    if (typeof candidate.historical === 'function') {
      const boundHistorical = candidate.historical
      return (symbol, options) => boundHistorical(symbol, options)
    }
  }

  const client = new YahooFinance()
  return (symbol, options) => client.historical(symbol, options)
}

/**
 * Builds a MarketDataAdapter backed by Yahoo Finance (or an injected fetcher for tests).
 */
export function createYahooMarketDataAdapter(fetchHistorical?: HistoricalFetcher): MarketDataAdapter {
  const fetchBars = fetchHistorical || getDefaultHistoricalFetcher()

  return {
    async getHistoricalHighLow(
      symbol: string,
      startDate: string | Date,
      endDate: string | Date
    ): Promise<HighLowResult> {
      const normalizedSymbol = normalizeMarketSymbol(symbol)
      if (!normalizedSymbol) {
        throw new Error('Market symbol is required')
      }

      try {
        const start = new Date(startDate)
        const end = new Date(endDate)
        if (isNaN(start.getTime()) || isNaN(end.getTime())) {
          throw new Error(`Invalid date range for symbol: ${normalizedSymbol}`)
        }

        const result = await fetchBars(normalizedSymbol, {
          period1: start,
          period2: end,
          interval: '1d',
        })

        if (!result || result.length === 0) {
          throw new Error(`No historical data found for symbol: ${normalizedSymbol}`)
        }

        let maxHigh = -Infinity
        let minLow = Infinity

        for (const day of result) {
          if (day.high > maxHigh) maxHigh = day.high
          if (day.low < minLow) minLow = day.low
        }

        return {
          high: maxHigh,
          low: minLow,
        }
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error)
        console.error(`[MarketData] Error fetching data for ${normalizedSymbol}:`, message)
        throw error
      }
    },
  }
}

export const defaultMarketDataAdapter = createYahooMarketDataAdapter()

/**
 * Fetches historical high and low prices for a given symbol within a date range.
 */
export async function getHistoricalHighLow(
  symbol: string,
  startDate: string | Date,
  endDate: string | Date
): Promise<HighLowResult> {
  return defaultMarketDataAdapter.getHistoricalHighLow(symbol, startDate, endDate)
}
