import { describe, it, expect, vi, afterAll, beforeAll } from 'vitest'
import { processTradeUpdate } from '../../utils/tradeUpdates'

describe('processTradeUpdate', () => {
  const mockDate = new Date(2025, 0, 15) // Jan 15, 2025

  beforeAll(() => {
    vi.useFakeTimers()
    vi.setSystemTime(mockDate)
  })

  afterAll(() => {
    vi.useRealTimers()
  })

  it('adds canonical exitDate (YYYY-MM-DD) when status changes from Open to Closed', () => {
    const current = { id: '1', status: 'Open', exitDate: '' }
    const update = { status: 'Closed' }

    const result = processTradeUpdate(current, update)

    expect(result.status).toBe('Closed')
    expect(result.exitDate).toBe('2025-01-15')
  })

  it('adds canonical exitDate when status changes from Open to Cancelled', () => {
    const current = { id: '1', status: 'Open' }
    const update = { status: 'Cancelled' }

    const result = processTradeUpdate(current, update)
    expect(result.exitDate).toBe('2025-01-15')
  })

  it('does NOT add exitDate if status stays Open', () => {
    const current = { id: '1', status: 'Open' }
    const update = { status: 'Open', duringJournal: 'Still waiting' }

    const result = processTradeUpdate(current, update)
    expect(result.exitDate).toBeUndefined()
  })

  it('does NOT add exitDate if updating unrelated fields', () => {
    const current = { id: '1', status: 'Open' }
    const update = { duringJournal: 'Updated note' }

    const result = processTradeUpdate(current, update)
    expect(result.exitDate).toBeUndefined()
  })

  it('does NOT overwrite existing exitDate if provided in update', () => {
    const current = { id: '1', status: 'Open' }
    const update = { status: 'Closed', exitDate: '2024-12-31' }

    const result = processTradeUpdate(current, update)
    expect(result.exitDate).toBe('2024-12-31')
  })
})
