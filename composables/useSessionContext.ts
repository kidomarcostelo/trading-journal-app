import { computed } from 'vue'
import type { ClientSessionContext, JournalEntry, JournalManifest, SessionMode } from '~/types'
import { useSafeState } from '~/utils/nuxtState'
import { useSettings } from './useSettings'

type BeforeJournalSwitchGuard = () => Promise<boolean> | boolean

let beforeSwitchGuard: BeforeJournalSwitchGuard | null = null
let inFlightLoad: Promise<void> | null = null

function getHttpStatusCode(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined
  const record = error as { statusCode?: unknown; status?: unknown; response?: { status?: unknown } }
  if (typeof record.statusCode === 'number') return record.statusCode
  if (typeof record.status === 'number') return record.status
  if (record.response && typeof record.response.status === 'number') return record.response.status
  return undefined
}

export const useSessionContext = () => {
  const sessionContext = useSafeState<ClientSessionContext | null>('session-context', () => null)
  const journals = useSafeState<JournalEntry[]>('session-journals', () => [])
  const activeJournalId = useSafeState<string | null>('session-active-journal-id', () => null)
  const selectedTradeId = useSafeState<string | null>('selected-trade-id', () => null)
  const journalSwitchEpoch = useSafeState<number>('journal-switch-epoch', () => 0)
  const isSwitchingJournal = useSafeState<boolean>('journal-switching', () => false)
  const hasLoaded = useSafeState<boolean>('session-context-loaded', () => false)

  const sessionComposable = typeof useUserSession === 'function' ? useUserSession() : null

  const mode = computed<SessionMode>(() => {
    if (sessionContext.value) return sessionContext.value.mode
    const runtimePublic = typeof useRuntimeConfig === 'function' ? useRuntimeConfig().public : undefined
    if (runtimePublic?.demoMode) return 'demo'
    const rawUser = sessionComposable?.user?.value as { isGuest?: boolean } | null | undefined
    if (rawUser?.isGuest) return 'guest'
    return 'user'
  })

  const isDemoOrGuest = computed(() => mode.value === 'demo' || mode.value === 'guest')
  const canPersist = computed(() => sessionContext.value?.canPersist ?? !isDemoOrGuest.value)
  const needsReauth = computed(() => sessionContext.value?.needsReauth ?? false)
  const needsJournalSetup = computed(() => sessionContext.value?.needsJournalSetup ?? false)
  const activeJournal = computed(() => journals.value.find(j => j.id === activeJournalId.value) ?? null)

  const markReauthRequired = () => {
    if (sessionContext.value) {
      sessionContext.value = {
        ...sessionContext.value,
        canPersist: false,
        canUploadMedia: false,
        needsReauth: true,
        needsJournalSetup: false,
      }
    }
  }

  const applyManifest = (manifest: JournalManifest & { mode?: SessionMode }) => {
    journals.value = manifest.journals || []
    activeJournalId.value = manifest.activeJournalId ?? null
    if (sessionContext.value) {
      sessionContext.value = {
        ...sessionContext.value,
        activeSpreadsheetId: manifest.activeJournalId ?? null,
        needsJournalSetup:
          sessionContext.value.mode === 'user' &&
          !sessionContext.value.needsReauth &&
          !manifest.activeJournalId,
      }
    }
  }

  const loadSessionContext = async (force = false): Promise<void> => {
    if (typeof $fetch !== 'function') return
    if (hasLoaded.value && !force) return
    if (inFlightLoad && !force) return inFlightLoad

    const run = async () => {
      try {
        const ctx = await $fetch<ClientSessionContext>('/api/session')
        sessionContext.value = ctx
        activeJournalId.value = ctx.activeSpreadsheetId

        if (ctx.needsReauth) {
          journals.value = []
          hasLoaded.value = true
          return
        }

        const manifest = await $fetch<JournalManifest & { mode: SessionMode }>('/api/journals')
        applyManifest(manifest)
        hasLoaded.value = true
      } catch (error: unknown) {
        if (getHttpStatusCode(error) === 401) {
          markReauthRequired()
          hasLoaded.value = true
        }
      }
    }

    inFlightLoad = run().finally(() => {
      inFlightLoad = null
    })
    return inFlightLoad
  }

  const resetCachedClientState = () => {
    selectedTradeId.value = null
    const settingsApi = useSettings()
    settingsApi?.resetSettings?.()
    if (typeof clearNuxtData === 'function') {
      clearNuxtData()
    }
    journalSwitchEpoch.value += 1
  }

  const registerBeforeJournalSwitch = (guard: BeforeJournalSwitchGuard): (() => void) => {
    beforeSwitchGuard = guard
    return () => {
      if (beforeSwitchGuard === guard) {
        beforeSwitchGuard = null
      }
    }
  }

  const mutateManifest = async (
    requiresFlushCheck: boolean,
    resetAfter: boolean,
    request: () => Promise<JournalManifest & { mode: SessionMode }>
  ): Promise<boolean> => {
    if (requiresFlushCheck && beforeSwitchGuard) {
      const proceed = await beforeSwitchGuard()
      if (!proceed) return false
    }

    isSwitchingJournal.value = true
    try {
      const updated = await request()
      applyManifest(updated)
      if (resetAfter) {
        resetCachedClientState()
      }
      return true
    } catch (error: unknown) {
      if (getHttpStatusCode(error) === 401) {
        markReauthRequired()
      }
      throw error
    } finally {
      isSwitchingJournal.value = false
    }
  }

  const switchJournal = async (journalId: string): Promise<boolean> => {
    if (!canPersist.value || !journalId || journalId === activeJournalId.value) return false
    return mutateManifest(true, true, () =>
      $fetch<JournalManifest & { mode: SessionMode }>('/api/journals/switch', {
        method: 'POST',
        body: { journalId },
      })
    )
  }

  const unlinkJournal = async (journalId: string): Promise<boolean> => {
    if (!canPersist.value || !journalId) return false
    const wasActive = journalId === activeJournalId.value
    return mutateManifest(wasActive, wasActive, () =>
      $fetch<JournalManifest & { mode: SessionMode }>(
        `/api/journals/${encodeURIComponent(journalId)}`,
        { method: 'DELETE' }
      )
    )
  }

  const resetSessionContext = () => {
    sessionContext.value = null
    journals.value = []
    activeJournalId.value = null
    hasLoaded.value = false
    resetCachedClientState()
  }

  const reauthenticate = () => {
    if (typeof window !== 'undefined') {
      window.location.href = '/api/auth/google'
    }
  }

  return {
    sessionContext,
    journals,
    activeJournalId,
    activeJournal,
    selectedTradeId,
    journalSwitchEpoch,
    isSwitchingJournal,
    mode,
    isDemoOrGuest,
    canPersist,
    needsReauth,
    needsJournalSetup,
    loadSessionContext,
    registerBeforeJournalSwitch,
    switchJournal,
    unlinkJournal,
    resetSessionContext,
    reauthenticate,
  }
}
