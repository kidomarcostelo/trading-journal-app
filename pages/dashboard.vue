<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, watch } from 'vue'
import { 
  LayoutDashboard, 
  PlusCircle, 
  RefreshCw, 
  ChevronsLeft,
  ChevronsRight,
  Filter,
  ArrowUp,
  ArrowDown,
  Trash2,
  X,
  ClipboardCheck
} from 'lucide-vue-next'
import type { Trade } from '~/types'
import SaveControls from '~/components/ui/SaveControls.vue'
import DeleteConfirmationModal from '~/components/ui/DeleteConfirmationModal.vue'
import FloatingChecklist from '~/components/FloatingChecklist.vue'
import TradeChipFilter from '~/components/TradeChipFilter.vue'
import { useUI } from '~/composables/useUI'
import { useJournalConfiguration } from '~/composables/useJournalConfiguration'
import { useSessionContext } from '~/composables/useSessionContext'
import { useTradeWorkspace } from '~/composables/useTradeWorkspace'
import { useDuration } from '~/composables/useDuration'

const { activeTab } = useUI()
const {
  categories: config,
  panels,
  isLoading: isSettingsLoading,
  loadConfiguration,
  resetConfiguration,
} = useJournalConfiguration()
const {
  selectedTradeId,
  journalSwitchEpoch,
  needsReauth,
  needsJournalSetup,
  reauthenticate,
  openConnectModal,
  loadSessionContext,
  registerBeforeJournalSwitch,
} = useSessionContext()
const isCreatingTrade = ref(false)

onMounted(async () => {
  await Promise.all([loadSessionContext(), loadConfiguration()])
})

const { getDuration } = useDuration()

// Fetch Trades
const { data: trades, refresh, pending } = await useFetch<Trade[]>('/api/trades')

const tradesListRef = computed<Trade[]>({
  get: () => trades.value || [],
  set: (next) => {
    trades.value = next
  },
})

const {
  saveMode,
  dirtyTradeIds,
  isDirty,
  isLoading,
  isDeleting: isDeletingTrade,
  activeTrade,
  analyticsTrades,
  filterPeriod,
  startDate,
  endDate,
  customRangeLabel,
  sortBy,
  sortDir,
  selectedChips,
  chipMatchMode,
  toggleChipFilter,
  clearChipFilters,
  filteredTrades,
  updateActiveTrade,
  setChecklistValidity,
  selectTrade: workspaceSelectTrade,
  triggerSave,
  deleteTrade,
  handleBeforeJournalSwitch,
  resetForJournalSwitch,
  dispose,
} = useTradeWorkspace({ trades: tradesListRef })

// Deletion modal target
const showDeleteModal = ref(false)
const tradeToDeleteId = ref<string | null>(null)

const showCalendar = ref(false)
watch(filterPeriod, (newVal) => {
  if (newVal === 'custom') showCalendar.value = true
})

const handleFilterClick = () => {
  if (filterPeriod.value === 'custom') {
    showCalendar.value = true
  }
}

const activeDetailTab = ref<'journal' | 'charts' | 'review' | 'analytics'>('journal')
const showChecklist = ref(false)

// Force re-render for live duration every minute
const now = ref(Date.now())
let durationInterval: ReturnType<typeof setInterval> | null = null

const tradeDuration = computed(() => {
  if (!activeTrade.value) return '--'
  void now.value
  return getDuration(
    activeTrade.value.date || activeTrade.value.createdAt,
    activeTrade.value.exitDate,
    activeTrade.value.status
  )
})

watch(() => journalSwitchEpoch.value, async () => {
  if (trades?.value) trades.value = []
  resetConfiguration()
  showDeleteModal.value = false
  tradeToDeleteId.value = null
  resetForJournalSwitch()
  isCreatingTrade.value = false
  await Promise.all([
    refresh?.(),
    loadConfiguration(true),
  ])
})

let unregisterBeforeJournalSwitch: (() => void) | null = null

const selectTrade = async (id: string) => {
  try {
    await workspaceSelectTrade(id)
    isCreatingTrade.value = false
  } catch {
    // Save / checklist validation failure already surfaced by TradeWorkspace
  }
}

const startCreateTrade = async () => {
  try {
    await workspaceSelectTrade(null)
    isCreatingTrade.value = true
  } catch {
    // Save / checklist validation failure already surfaced by TradeWorkspace
  }
}

const handleManualSave = async () => {
  try {
    await triggerSave()
  } catch {
    // Save / checklist validation failure already surfaced by TradeWorkspace
  }
}

const handleTradeCreated = async (newTrade?: Partial<Trade>) => {
  await Promise.all([refresh(), loadConfiguration(true)])
  isCreatingTrade.value = false
  if (newTrade?.id) {
    selectedTradeId.value = String(newTrade.id)
  }
}

const confirmDelete = (id: string) => {
  tradeToDeleteId.value = id
  showDeleteModal.value = true
}

const closeDeleteModal = () => {
  showDeleteModal.value = false
  tradeToDeleteId.value = null
}

const executeDelete = async () => {
  if (!tradeToDeleteId.value) return
  try {
    await deleteTrade(tradeToDeleteId.value)
    closeDeleteModal()
  } catch {
    // Error notification handled inside TradeWorkspace
  }
}

const formatDate = (val: unknown) => {
  if (!val) return '--'
  return String(val)
}

// List Resizing Logic
const listWidth = ref(320)
const lastListWidth = ref(320)
const isResizingList = ref(false)
const isListCollapsed = computed(() => listWidth.value <= 120)

const startListResize = () => {
  isResizingList.value = true
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
}

const doListResize = (e: MouseEvent) => {
  if (!isResizingList.value) return
  // We need sidebar width here to calculate correctly
  const { sidebarWidth } = useUI()
  const newWidth = Math.max(100, Math.min(e.clientX - sidebarWidth.value, 600))
  listWidth.value = newWidth
  if (newWidth > 120) lastListWidth.value = newWidth
}

const stopListResize = () => {
  isResizingList.value = false
}

const toggleListCollapse = () => {
  if (isListCollapsed.value) listWidth.value = Math.max(320, lastListWidth.value)
  else { lastListWidth.value = listWidth.value; listWidth.value = 100 }
}

onMounted(() => {
  window.addEventListener('mousemove', doListResize)
  window.addEventListener('mouseup', stopListResize)
  durationInterval = setInterval(() => { now.value = Date.now() }, 60000)
  unregisterBeforeJournalSwitch = registerBeforeJournalSwitch(handleBeforeJournalSwitch)
})

onUnmounted(() => {
  window.removeEventListener('mousemove', doListResize)
  window.removeEventListener('mouseup', stopListResize)
  if (durationInterval) clearInterval(durationInterval)
  unregisterBeforeJournalSwitch?.()
  dispose()
})
</script>

<template>
  <!-- Layout provides Pane 1 (Sidebar) and Handle 1 -->
  <div class="flex-1 flex overflow-hidden">
    <!-- Pane 2: Trade List -->
    <section 
      data-testid="pane-list" 
      :style="{ width: `${listWidth}px` }"
      class="flex-shrink-0 border-r border-terminal-gray flex flex-col bg-terminal-black overflow-hidden relative"
    >
      <div 
        class="border-b border-terminal-gray flex flex-col gap-3 bg-terminal-black"
        :class="isListCollapsed ? 'p-2' : 'p-4'"
      >
        <div class="flex items-center" :class="isListCollapsed ? 'flex-col gap-2' : 'justify-between'">
          <h2 v-if="!isListCollapsed" class="font-medium text-terminal-highlight truncate">Trades</h2>
          <div class="flex items-center gap-1">
            <button @click="toggleListCollapse" class="p-1.5 text-terminal-text/60 hover:text-terminal-highlight transition-all">
              <ChevronsRight v-if="isListCollapsed" class="w-4 h-4" />
              <ChevronsLeft v-else class="w-4 h-4" />
            </button>
            <button @click="() => refresh()" class="p-1.5 text-terminal-text/60 hover:text-terminal-highlight transition-all" :disabled="pending">
              <RefreshCw :class="['w-4 h-4', pending ? 'animate-spin' : '']" />
            </button>
            <button v-if="!isListCollapsed" @click="startCreateTrade" class="p-1.5 text-terminal-accent hover:bg-terminal-accent/10 rounded-md transition-all">
              <PlusCircle class="w-4 h-4" />
            </button>
          </div>
        </div>

        <div v-if="!isListCollapsed" class="flex flex-col gap-2">
           <div class="flex items-center gap-2">
             <div class="relative flex-1">
               <select 
                 v-model="filterPeriod" 
                 @click="handleFilterClick"
                 class="w-full appearance-none bg-terminal-black border border-terminal-gray/30 rounded px-2 py-1 text-xs text-terminal-text hover:border-terminal-gray/50 focus:border-terminal-accent outline-none cursor-pointer"
               >
                 <option value="all">All Time</option>
                 <option value="week">This Week</option>
                 <option value="last-week">Last Week</option>
                 <option value="month">This Month</option>
                 <option value="last-month">Last Month</option>
                 <option value="custom">
                   {{ filterPeriod === 'custom' ? customRangeLabel : 'Custom Range' }}
                 </option>
               </select>
               <Filter class="w-3 h-3 absolute right-2 top-1.5 text-terminal-text/40 pointer-events-none" />
             </div>
             <div class="relative flex-1 group flex items-center gap-1">
               <div class="relative flex-1">
                 <select v-model="sortBy" class="w-full appearance-none bg-terminal-black border border-terminal-gray/30 rounded px-2 py-1 text-xs text-terminal-text hover:border-terminal-gray/50 focus:border-terminal-accent outline-none cursor-pointer">
                   <option value="Date">Date</option>
                   <option value="Status">Status</option>
                   <option value="Pair">Pair</option>
                 </select>
               </div>
               <button 
                 @click="sortDir = sortDir === 'asc' ? 'desc' : 'asc'"
                 class="p-1 hover:bg-terminal-gray/20 rounded transition-colors text-terminal-text/60 hover:text-terminal-highlight"
                 :title="sortDir === 'asc' ? 'Sort Ascending' : 'Sort Descending'"
               >
                 <ArrowUp v-if="sortDir === 'asc'" class="w-3.5 h-3.5" />
                 <ArrowDown v-else class="w-3.5 h-3.5" />
               </button>
             </div>
           </div>

           <!-- Custom Date Range Picker -->
           <div v-if="filterPeriod === 'custom' && showCalendar" class="animate-in fade-in slide-in-from-top-1 duration-200">
             <CalendarRange 
               v-model:startDate="startDate"
               v-model:endDate="endDate"
               inline
               @close="showCalendar = false"
             />
           </div>

           <!-- Chip Filter Controls -->
           <TradeChipFilter
             v-if="config?.length"
             :categories="config"
             :selected-chips="selectedChips"
             :match-mode="chipMatchMode"
             @toggle="toggleChipFilter"
             @update:match-mode="chipMatchMode = $event"
             @clear="clearChipFilters"
           />
        </div>
      </div>
      
      <div class="flex-1 overflow-y-auto overflow-x-hidden">
        <TradeList 
          :trades="trades || []" 
          :active-id="selectedTradeId"
          :collapsed="isListCollapsed"
          :filter-period="filterPeriod"
          :start-date="startDate"
          :end-date="endDate"
          :sort-by="sortBy"
          :sort-dir="sortDir"
          :selected-chips="selectedChips"
          :chip-match-mode="chipMatchMode"
          @select="selectTrade"
          @delete="confirmDelete"
        />
      </div>
    </section>

    <!-- Handle 2 -->
    <div 
      @mousedown.prevent="startListResize"
      class="w-1 h-full cursor-col-resize hover:bg-terminal-accent/50 transition-colors z-20 flex-shrink-0 bg-terminal-gray/10"
    ></div>

    <!-- Pane 3: Main Detail View -->
    <main data-testid="pane-detail" class="flex-1 bg-terminal-dark overflow-y-auto relative flex flex-col">
      <div v-if="isCreatingTrade" class="flex-1 flex flex-col w-full h-full">
        <div class="flex items-center justify-between p-6 border-b border-terminal-gray/30 bg-terminal-black/20 shrink-0">
          <h2 class="text-xl font-bold text-terminal-highlight">Log New Trade</h2>
          <button @click="isCreatingTrade = false" class="text-terminal-text/40 hover:text-terminal-text transition-colors">
            <X class="w-5 h-5" />
          </button>
        </div>
        <div class="flex-1 min-h-0">
          <TradeForm :config="config || []" @success="handleTradeCreated" />
        </div>
      </div>

      <div v-else-if="activeTrade" class="p-8 w-full flex-1">
        <!-- Active Trade Detail Rendering -->
        <div class="mb-8 flex flex-col gap-6">
           <div class="flex flex-col md:flex-row md:items-end justify-between gap-6">
             <div class="flex flex-col gap-2">
               <div class="flex items-center gap-3">
                 <h1 class="text-3xl font-bold text-terminal-highlight tracking-tight">{{ activeTrade.pair }}</h1>
                 <button @click="confirmDelete(activeTrade.id)" class="ml-2 p-1.5 rounded-lg text-terminal-text/40 hover:text-error hover:bg-error/10 transition-all"><Trash2 class="w-4 h-4" /></button>
               </div>
               <div class="flex items-center gap-4 text-sm text-terminal-text/60">
                 <span :class="activeTrade.status === 'Open' ? 'text-emerald-400 font-medium' : ''">{{ activeTrade.status }}</span>
                 <span class="w-1 h-1 rounded-full bg-terminal-gray/40"></span>
                 <span>{{ activeTrade.market }}</span>
                 <span class="w-1 h-1 rounded-full bg-terminal-gray/40"></span>
                 <span>{{ formatDate(activeTrade.date || activeTrade.createdAt) }}</span>
                 <span class="w-1 h-1 rounded-full bg-terminal-gray/40"></span>
                 <span>{{ tradeDuration }}</span>
               </div>
             </div>
             <TradeStats :trades="filteredTrades" />
           </div>
        </div>

        <div class="flex items-center gap-6 border-b border-terminal-gray mb-6">
          <button @click="activeDetailTab = 'journal'" class="pb-2 text-sm font-medium transition-colors relative" :class="activeDetailTab === 'journal' ? 'text-terminal-highlight' : 'text-terminal-text/60'">
            Journal <span v-if="activeDetailTab === 'journal'" class="absolute bottom-0 left-0 w-full h-0.5 bg-terminal-accent"></span>
          </button>
          <button @click="activeDetailTab = 'charts'" class="pb-2 text-sm font-medium transition-colors relative" :class="activeDetailTab === 'charts' ? 'text-terminal-highlight' : 'text-terminal-text/60'">
            Charts <span v-if="activeDetailTab === 'charts'" class="absolute bottom-0 left-0 w-full h-0.5 bg-terminal-accent"></span>
          </button>
          <button @click="activeDetailTab = 'review'" class="pb-2 text-sm font-medium transition-colors relative" :class="activeDetailTab === 'review' ? 'text-terminal-highlight' : 'text-terminal-text/60'">
            Review <span v-if="activeDetailTab === 'review'" class="absolute bottom-0 left-0 w-full h-0.5 bg-terminal-accent"></span>
          </button>
          <button @click="activeDetailTab = 'analytics'" class="pb-2 text-sm font-medium transition-colors relative" :class="activeDetailTab === 'analytics' ? 'text-terminal-highlight' : 'text-terminal-text/60'">
            Analytics <span v-if="activeDetailTab === 'analytics'" class="absolute bottom-0 left-0 w-full h-0.5 bg-terminal-accent"></span>
          </button>
        </div>
        
        <div v-if="activeDetailTab === 'journal'" class="space-y-4">
           <CollapsibleSection title="Trade Data">
             <TradeDataTable :trade="activeTrade" :config="config || []" @update="updateActiveTrade" />
           </CollapsibleSection>

           <!-- Dynamic Configurable Panels -->
           <template v-if="panels.length">
             <CollapsibleSection 
               v-for="panel in panels" 
               :key="panel.id" 
               :title="panel.title"
             >
               <ChipPanel 
                 v-if="config" 
                 :config="config" 
                 :title="panel.title"
                 :categories="panel.categories"
                 :modelValue="activeTrade" 
                 @update:modelValue="updateActiveTrade" 
               />
               <div v-else class="text-sm text-terminal-text/60 animate-pulse">Loading categories...</div>
             </CollapsibleSection>
           </template>
           <div v-else-if="!isSettingsLoading" class="text-center py-12 border border-dashed border-terminal-gray rounded-xl opacity-30">
             <p class="text-sm italic">No journal panels configured. <NuxtLink to="/settings" class="text-terminal-accent hover:underline">Go to settings</NuxtLink></p>
           </div>
        </div>
        <div v-else-if="activeDetailTab === 'charts'" class="space-y-4">
           <CollapsibleSection title="Screenshots"><TradeScreenshots :trade="activeTrade" @update="updateActiveTrade" /></CollapsibleSection>
        </div>
        <div v-else-if="activeDetailTab === 'review'"><TradeReview :trade="activeTrade" :config="config || []" @update="updateActiveTrade" /></div>
        <div v-else-if="activeDetailTab === 'analytics'">
          <AnalyticsDashboard :trades="analyticsTrades" />
        </div>
      </div>

      <div v-else-if="needsReauth" class="p-8 max-w-2xl mx-auto text-center py-20 space-y-4">
        <LayoutDashboard class="w-12 h-12 mx-auto text-amber-400/70" />
        <h3 class="text-lg font-semibold text-terminal-highlight">Google Authentication Required</h3>
        <p class="text-sm text-terminal-text/60">Your Google OAuth session expired or is missing required spreadsheet/Drive permissions.</p>
        <button @click="reauthenticate" class="px-5 py-2.5 bg-terminal-accent text-terminal-black font-bold rounded-lg hover:bg-white transition-colors">
          Re-authenticate with Google
        </button>
      </div>

      <div v-else-if="needsJournalSetup" class="p-8 max-w-2xl mx-auto text-center py-20 space-y-5">
        <LayoutDashboard class="w-12 h-12 mx-auto text-terminal-accent/60" />
        <div class="space-y-2">
          <h3 class="text-lg font-semibold text-terminal-highlight">Connect or Create a Journal</h3>
          <p class="text-sm text-terminal-text/60">No Google Sheet Journal is linked to your account yet. Choose how you want to get started.</p>
        </div>
        <div class="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            data-testid="dashboard-create-journal"
            @click="openConnectModal('create')"
            class="px-5 py-2.5 bg-terminal-accent text-terminal-black font-bold rounded-lg hover:bg-white transition-colors text-xs"
          >
            Create New Journal
          </button>
          <button
            type="button"
            data-testid="dashboard-initialize-journal"
            @click="openConnectModal('initialize')"
            class="px-5 py-2.5 bg-terminal-black border border-terminal-gray text-terminal-highlight font-semibold rounded-lg hover:border-terminal-accent transition-colors text-xs"
          >
            Initialize Sheet Link
          </button>
          <button
            type="button"
            data-testid="dashboard-attach-journal"
            @click="openConnectModal('attach')"
            class="px-5 py-2.5 bg-terminal-black border border-terminal-gray text-terminal-highlight font-semibold rounded-lg hover:border-terminal-accent transition-colors text-xs"
          >
            Attach Existing Link
          </button>
        </div>
      </div>

      <div v-else class="p-8 max-w-4xl mx-auto text-center py-20 text-terminal-text/40">
        <TradeStats v-if="(trades?.length || 0) > 0" :trades="filteredTrades" class="max-w-xl mx-auto mb-10 text-left" />
        <LayoutDashboard class="w-12 h-12 mx-auto mb-4 opacity-20" />
        <h3 class="text-lg font-medium">Select a trade to view details</h3>
      </div>
    </main>

        <SaveControls v-if="activeTrade" v-model="saveMode" :is-dirty="isDirty" :is-loading="isLoading" :dirty-count="dirtyTradeIds.size" @save="handleManualSave" />

        <!-- Floating Checklist Widget -->
        <div v-if="activeTrade" class="fixed bottom-24 right-6 z-40 flex flex-col items-end">
          <transition
            enter-active-class="transition duration-200 ease-out"
            enter-from-class="transform translate-y-4 opacity-0"
            enter-to-class="transform translate-y-0 opacity-100"
            leave-active-class="transition duration-150 ease-in"
            leave-from-class="transform translate-y-0 opacity-100"
            leave-to-class="transform translate-y-4 opacity-0"
          >
            <div v-if="showChecklist" class="mb-4">
              <FloatingChecklist 
                :key="activeTrade.id"
                :modelValue="activeTrade?.checklistRulesChecked || []"
                :strategy="activeTrade?.tags?.['Entry Strategies'] || activeTrade?.tags?.Strategies"
                @update:modelValue="(val) => updateActiveTrade({ checklistRulesChecked: val })"
                @update:score="(score) => updateActiveTrade({ checklistScore: score })"
                @update:tier="(tier) => updateActiveTrade({ tier: tier })"
                @update:isValid="setChecklistValidity"
              />
            </div>
          </transition>
          
          <button 
            @click="showChecklist = !showChecklist"
            class="group relative flex items-center justify-center bg-terminal-highlight text-terminal-black rounded-full p-4 shadow-lg shadow-terminal-highlight/20 hover:shadow-terminal-highlight/40 hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200"
            title="Setup Checklist"
          >
            <X v-if="showChecklist" class="w-6 h-6" />
            <ClipboardCheck v-else class="w-6 h-6" />
            <span v-if="activeTrade?.tier && !showChecklist" class="absolute -top-1 -right-1 min-w-[20px] h-[20px] px-1 bg-emerald-500 rounded-full border-2 border-terminal-black flex items-center justify-center text-[10px] font-bold text-white shadow-sm">
              {{ activeTrade.tier.charAt(0) }}
            </span>
          </button>
        </div>

        <DeleteConfirmationModal :is-open="showDeleteModal" :is-deleting="isDeletingTrade" @close="closeDeleteModal" @confirm="executeDelete" />

      </div>

    </template>

    