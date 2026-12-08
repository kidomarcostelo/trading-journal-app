import { describe, it, expect, vi, beforeEach } from 'vitest'
import guestHandler from '../../../server/api/auth/guest.post'

describe('POST /api/auth/guest', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('replaceUserSession', vi.fn().mockResolvedValue(true))
  })

  it('replaces any prior session with a clean guest session (no leaked OAuth secure tokens)', async () => {
    const event = {} as any
    const response = await guestHandler(event)

    expect(replaceUserSession).toHaveBeenCalledWith(event, {
      user: {
        email: 'guest@portfolio.demo',
        name: 'Guest Trader',
        isGuest: true,
      },
    })
    expect(response).toEqual({ success: true })
  })
})
