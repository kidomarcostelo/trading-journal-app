import { defineEventHandler } from 'h3'
import { GUEST_EMAIL } from '../../session/sessionContext'

export default defineEventHandler(async (event) => {
  await replaceUserSession(event, {
    user: {
      email: GUEST_EMAIL,
      name: 'Guest Trader',
      isGuest: true,
    },
  })
  return { success: true }
})
