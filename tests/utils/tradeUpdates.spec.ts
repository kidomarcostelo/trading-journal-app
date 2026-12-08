import { describe, it, expect } from 'vitest'
import { getPnLClass } from '../../utils/tradeUpdates'

describe('getPnLClass', () => {
  it('returns positive, negative, and neutral classes across card and modal variants', () => {
    expect(getPnLClass({ pnl: 150 })).toContain('text-emerald-500')
    expect(getPnLClass({ pnl: -25 })).toContain('text-rose-500')
    expect(getPnLClass({ pnl: 0 })).toContain('text-terminal-text')

    expect(getPnLClass({ pnl: 100 }, 'modal')).toContain('text-emerald-400')
    expect(getPnLClass({ pnl: -10 }, 'modal')).toContain('text-rose-400')
    expect(getPnLClass({}, 'modal')).toContain('text-terminal-text')
  })
})
