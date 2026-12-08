declare module '#auth-utils' {
  interface User {
    email: string
    name?: string
    picture?: string
    isGuest?: boolean
  }

  interface SecureSessionData {
    googleAccessToken?: string
    googleRefreshToken?: string
    googleTokenExpiresAt?: number
    googleScope?: string
    activeSpreadsheetId?: string | null
  }
}

export {}
