import type { NewTradeInput, Trade, TradePatch } from '~/types'
import type { TradeStorageAdapter } from './tradeRepository'
import { applyTradePatch, buildCreatedTrade, DuplicateTradeIdError, TradeNotFoundError } from './tradeSchema'

/**
 * In-memory storage adapter implementing the TradeStorageAdapter seam for tests and no-sheet fallbacks.
 */
export class InMemoryTradeAdapter implements TradeStorageAdapter {
  private readonly trades = new Map<string, Trade>()
  private nextNumericId = 1

  constructor(initialTrades: Trade[] = []) {
    for (const trade of initialTrades) {
      this.trades.set(trade.id, structuredClone(trade))
      this.trackNumericId(trade.id)
    }
  }

  private trackNumericId(id: string): void {
    const parsed = Number(id)
    if (Number.isInteger(parsed) && parsed >= this.nextNumericId) {
      this.nextNumericId = parsed + 1
    }
  }

  async list(): Promise<Trade[]> {
    return Array.from(this.trades.values(), trade => structuredClone(trade))
  }

  async create(input: NewTradeInput): Promise<Trade> {
    const requestedId = input.id !== undefined ? String(input.id).trim() : ''
    if (requestedId && this.trades.has(requestedId)) {
      throw new DuplicateTradeIdError(requestedId)
    }

    const id = requestedId || String(this.nextNumericId++)
    this.trackNumericId(id)

    const created = buildCreatedTrade(input, id)
    this.trades.set(created.id, structuredClone(created))
    return structuredClone(created)
  }

  async update(id: string, patch: TradePatch): Promise<Trade> {
    const existing = this.trades.get(id)
    if (!existing) {
      throw new TradeNotFoundError(id)
    }
    const merged = applyTradePatch(existing, patch)
    this.trades.set(id, structuredClone(merged))
    return structuredClone(merged)
  }

  async updateMany(patches: Array<{ id: string } & TradePatch>): Promise<Trade[]> {
    if (patches.length === 0) return []

    const staged: Trade[] = []
    for (const { id, ...patch } of patches) {
      const existing = this.trades.get(id)
      if (!existing) {
        throw new TradeNotFoundError(id)
      }
      staged.push(applyTradePatch(existing, patch))
    }

    for (const trade of staged) {
      this.trades.set(trade.id, structuredClone(trade))
    }
    return staged.map(trade => structuredClone(trade))
  }

  async delete(id: string): Promise<void> {
    if (!this.trades.has(id)) {
      throw new TradeNotFoundError(id)
    }
    this.trades.delete(id)
  }
}
