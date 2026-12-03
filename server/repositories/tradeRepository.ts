import type { NewTradeInput, Trade, TradePatch } from '~/types'

export interface TradeStorageAdapter {
  list(): Promise<Trade[]>
  create(input: NewTradeInput): Promise<Trade>
  update(id: string, patch: TradePatch): Promise<Trade>
  updateMany(patches: Array<{ id: string } & TradePatch>): Promise<Trade[]>
  delete(id: string): Promise<void>
}

export interface TradeRepository {
  list(): Promise<Trade[]>
  create(input: NewTradeInput): Promise<Trade>
  update(id: string, patch: TradePatch): Promise<Trade>
  updateMany(patches: Array<{ id: string } & TradePatch>): Promise<Trade[]>
  delete(id: string): Promise<void>
}

/**
 * Create a TradeRepository backed by an injected storage adapter.
 */
export function createTradeRepository(adapter: TradeStorageAdapter): TradeRepository {
  return {
    list: () => adapter.list(),
    create: (input) => adapter.create(input),
    update: (id, patch) => adapter.update(id, patch),
    updateMany: (patches) => adapter.updateMany(patches),
    delete: (id) => adapter.delete(id),
  }
}
