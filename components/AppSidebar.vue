<script setup lang="ts">
import { onMounted, watch } from 'vue'
import { LogOut } from 'lucide-vue-next'
import { useUI } from '~/composables/useUI'
import { useSessionContext } from '~/composables/useSessionContext'
import PaneNav from '~/components/PaneNav.vue'

const { sidebarWidth, isSidebarCollapsed, activeTab, toggleSidebar } = useUI()
const { user, clear } = useUserSession()
const {
  mode,
  isDemoOrGuest,
  journals,
  activeJournalId,
  canPersist,
  needsReauth,
  needsJournalSetup,
  isSwitchingJournal,
  loadSessionContext,
  switchJournal,
  openConnectModal,
  resetSessionContext,
  reauthenticate,
} = useSessionContext()
const route = useRoute()

onMounted(() => {
  void loadSessionContext()
})

// Sync active tab based on route if necessary
watch(() => route.path, (path) => {
  if (path === '/settings') activeTab.value = 'settings'
  else if (path === '/analytics') activeTab.value = 'analytics'
  else if (path === '/dashboard' && (activeTab.value === 'settings' || activeTab.value === 'analytics')) {
    activeTab.value = 'daily-trades'
  }
}, { immediate: true })

const handleTabChange = (tab: string) => {
  activeTab.value = tab
  if (tab === 'settings') {
    navigateTo('/settings')
  } else if (tab === 'analytics') {
    navigateTo('/analytics')
  } else {
    navigateTo('/dashboard')
  }
}

const handleJournalChange = async (event: Event) => {
  const selectEl = event.target as HTMLSelectElement
  const nextId = selectEl.value
  if (!nextId) return
  try {
    const switched = await switchJournal(nextId)
    if (!switched) {
      selectEl.value = activeJournalId.value || ''
    }
  } catch (err) {
    selectEl.value = activeJournalId.value || ''
    console.error('Failed to switch Journal:', err)
  }
}

const logout = async () => {
  await clear()
  resetSessionContext()
  navigateTo('/login')
}
</script>

<template>
  <div
    :style="{ width: `${sidebarWidth}px` }"
    class="flex-shrink-0 relative transition-[width] duration-0 ease-linear overflow-hidden bg-terminal-dark h-full flex flex-col"
  >
    <PaneNav
      class="flex-1"
      :active-tab="activeTab"
      :collapsed="isSidebarCollapsed"
      @update:active-tab="handleTabChange"
      @toggle-collapse="toggleSidebar"
    />

    <!-- Journal Switcher / Session Status & Logout -->
    <div class="p-2 border-t border-terminal-gray bg-terminal-black/50 flex-shrink-0 space-y-2">
      <div v-if="!isSidebarCollapsed && needsReauth" class="px-2 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-1.5">
        <p class="text-[11px] font-medium text-amber-300 leading-snug">
          Google session expired or permissions incomplete.
        </p>
        <button
          @click="reauthenticate"
          class="w-full py-1 px-2 text-[11px] font-bold rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 transition-colors"
        >
          Re-authenticate with Google
        </button>
      </div>

      <div v-else-if="!isSidebarCollapsed && mode === 'user' && journals.length > 0" class="px-1 space-y-1">
        <div class="flex items-center justify-between px-1">
          <label class="block text-[10px] font-bold uppercase tracking-wider text-terminal-text/40">
            Journal
          </label>
          <button
            type="button"
            data-testid="sidebar-connect-journal"
            :disabled="!canPersist || isSwitchingJournal"
            @click="openConnectModal('create')"
            class="text-[10px] font-semibold text-terminal-accent hover:underline disabled:opacity-50"
          >
            + Connect
          </button>
        </div>
        <select
          data-testid="journal-switcher"
          :value="activeJournalId || ''"
          :disabled="!canPersist || isSwitchingJournal"
          @change="handleJournalChange"
          class="w-full bg-terminal-black border border-terminal-gray rounded-md px-2 py-1.5 text-xs text-terminal-highlight focus:border-terminal-accent outline-none cursor-pointer disabled:opacity-50 truncate"
        >
          <option v-for="journal in journals" :key="journal.id" :value="journal.id">
            {{ journal.title }}
          </option>
        </select>
      </div>

      <div v-else-if="!isSidebarCollapsed && needsJournalSetup" class="px-2 py-1.5 rounded-lg bg-terminal-black border border-terminal-gray/70">
        <button
          type="button"
          data-testid="sidebar-setup-journal"
          @click="openConnectModal('create')"
          class="block w-full text-left text-[11px] text-terminal-accent hover:underline font-medium"
        >
          Connect or Create a Journal
        </button>
      </div>

      <div v-if="!isSidebarCollapsed && isDemoOrGuest" class="px-2 py-1">
        <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-semibold bg-terminal-accent/10 text-terminal-accent border border-terminal-accent/20">
          <span class="w-1.5 h-1.5 rounded-full bg-terminal-accent animate-pulse"></span>
          Live Demo Sandbox
        </span>
      </div>

      <button
        @click="logout"
        class="w-full flex items-center gap-3 p-2 rounded-lg hover:bg-rose-500/10 text-terminal-text/60 hover:text-rose-400 transition-all group"
        :class="isSidebarCollapsed ? 'justify-center' : ''"
        :title="isSidebarCollapsed ? 'Logout' : ''"
      >
        <LogOut class="w-5 h-5 group-hover:rotate-12 transition-transform" />
        <span v-if="!isSidebarCollapsed" class="text-sm font-medium truncate">{{ isDemoOrGuest ? 'Exit Demo' : (user?.email?.split('@')[0] || 'Logout') }}</span>
      </button>
    </div>
  </div>
</template>
