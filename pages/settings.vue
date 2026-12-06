<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { 
  X, 
  Save, 
  GripVertical, 
  Plus, 
  ArrowLeft,
  Check,
  Trash2,
  Settings as SettingsIcon,
  Layers,
  ChevronRight,
  ChevronDown,
  Library,
  ExternalLink
} from 'lucide-vue-next'
import { useJournalConfiguration } from '~/composables/useJournalConfiguration'
import { useToast } from '~/composables/useToast'
import { useSessionContext } from '~/composables/useSessionContext'
import JournalProvisioningForm from '~/components/JournalProvisioningForm.vue'
import { getHttpErrorMessage } from '~/utils/httpErrors'
import {
  cloneJournalConfiguration,
  createEmptyJournalConfiguration,
  deleteTagCategoryFromConfig,
} from '~/utils/journalConfiguration'
import type {
  ChecklistRule,
  ChipCategory,
  JournalConfiguration,
  JournalPanelConfig,
  TierThreshold,
} from '~/types'

const {
  configuration,
  isLoading: isConfigLoading,
  isSaving,
  loadConfiguration,
  saveConfiguration,
} = useJournalConfiguration()
const { addToast } = useToast()
const {
    mode,
    isDemoOrGuest,
    canPersist,
    journals,
    activeJournalId,
    needsReauth,
    needsJournalSetup,
    isSwitchingJournal,
    journalSwitchEpoch,
    loadSessionContext,
    switchJournal,
    unlinkJournal,
    reauthenticate,
} = useSessionContext()

const localConfig = ref<JournalConfiguration>(cloneJournalConfiguration(configuration.value))

const localPanels = computed<JournalPanelConfig[]>({
    get: () => localConfig.value.panels,
    set: (next) => {
        localConfig.value.panels = next
    },
})
const localChips = computed<ChipCategory[]>({
    get: () => localConfig.value.categories,
    set: (next) => {
        localConfig.value.categories = next
    },
})
const localTradeFormChips = computed<string[]>({
    get: () => localConfig.value.visibleTradeFormChips,
    set: (next) => {
        localConfig.value.visibleTradeFormChips = next
    },
})

const canSaveConfiguration = computed(() =>
    !isSaving.value &&
    !isConfigLoading.value &&
    !needsReauth.value &&
    !(mode.value === 'user' && needsJournalSetup.value)
)

const initLocalState = async (force = false) => {
    const loaded = await loadConfiguration(force)
    localConfig.value = cloneJournalConfiguration(loaded)
}

onMounted(() => {
    void loadSessionContext()
    void initLocalState()
})

watch(() => journalSwitchEpoch.value, async () => {
    localConfig.value = createEmptyJournalConfiguration()
    await initLocalState(true)
})

const handleSwitchJournal = async (journalId: string) => {
    try {
        const switched = await switchJournal(journalId)
        if (switched) {
            addToast({ title: 'Journal Switched', message: 'Active Journal updated', type: 'success' })
        }
    } catch {
        addToast({ title: 'Error', message: 'Failed to switch Journal', type: 'error' })
    }
}

const handleUnlinkJournal = async (journalId: string) => {
    try {
        await unlinkJournal(journalId)
        addToast({ title: 'Journal Unlinked', message: 'Removed from your list without deleting the spreadsheet', type: 'success' })
    } catch {
        addToast({ title: 'Error', message: 'Failed to unlink Journal', type: 'error' })
    }
}

const availableCategories = computed(() => {
    const used = new Set(localPanels.value.flatMap(p => p.categories))
    return localChips.value.filter(c => !used.has(c.id)).map(c => c.id)
})

const addPanel = () => {
    localPanels.value.push({
        id: 'panel-' + Date.now(),
        title: 'New Panel',
        categories: []
    })
}

const removePanel = (panelId: string) => {
    localPanels.value = localPanels.value.filter(p => p.id !== panelId)
}

const removeCategory = (catId: string, panelId: string) => {
    const panel = localPanels.value.find(p => p.id === panelId)
    if (panel) {
        panel.categories = panel.categories.filter(c => c !== catId)
    }
}

const handleSaveConfiguration = async () => {
    try {
        const { configuration: saved, persisted } = await saveConfiguration(localConfig.value)
        localConfig.value = cloneJournalConfiguration(saved)
        addToast({
            title: persisted ? 'Success' : 'Sandbox Updated',
            message: persisted
                ? 'Configuration saved successfully'
                : 'Configuration updated in Live Demo Sandbox (not written to Google Sheets)',
            type: persisted ? 'success' : 'info',
        })
    } catch (e: unknown) {
        addToast({
            title: 'Error',
            message: getHttpErrorMessage(e, 'Failed to save configuration'),
            type: 'error',
        })
    }
}

const handleSaveChecklist = async (
    strategyName: string,
    rules: ChecklistRule[],
    tiers: TierThreshold[]
) => {
    const nextConfig = cloneJournalConfiguration(localConfig.value)
    nextConfig.strategyChecklists[strategyName] = {
        rules: rules.map(r => ({ ...r })),
        tiers: tiers.map(t => ({ ...t })),
    }
    const { configuration: saved } = await saveConfiguration(nextConfig)
    localConfig.value = cloneJournalConfiguration(saved)
}

// --- Chip Library Management ---
const editingCategoryId = ref<string | null>(null)
const newCategoryName = ref('')
const newValueInputs = ref<Record<string, string>>({})

const addCategory = () => {
    if (!newCategoryName.value.trim()) return
    const id = newCategoryName.value.trim()
    if (localChips.value.find(c => c.id === id)) {
        addToast({ title: 'Error', message: 'Category already exists', type: 'error' })
        return
    }
    localChips.value.push({ id, values: [] })
    newCategoryName.value = ''
    addToast({ title: 'Added', message: `Category "${id}" created locally`, type: 'info' })
}

const removeCategoryFromLibrary = (id: string) => {
    localConfig.value = deleteTagCategoryFromConfig(localConfig.value, id)
    if (editingCategoryId.value === id) {
        editingCategoryId.value = null
    }
}

const addValueToCategory = (catId: string) => {
    const input = newValueInputs.value[catId]?.trim()
    if (!input) return
    const cat = localChips.value.find(c => c.id === catId)
    if (cat) {
        if (!cat.values.includes(input)) {
            cat.values.push(input)
        }
        newValueInputs.value[catId] = ''
    }
}

const removeValueFromCategory = (catId: string, value: string) => {
    const cat = localChips.value.find(c => c.id === catId)
    if (cat) {
        cat.values = cat.values.filter(v => v !== value)
    }
}

// Drag and Drop Logic
const draggedItem = ref<{ catId: string, sourcePanelId: string | 'available' } | null>(null)

const onDragStart = (e: DragEvent, catId: string, sourcePanelId: string | 'available') => {
    if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', JSON.stringify({ catId, sourcePanelId }))
    }
    draggedItem.value = { catId, sourcePanelId }
}

const onDrop = (e: DragEvent, targetPanelId: string | 'available') => {
    const data = e.dataTransfer?.getData('text/plain')
    if (!data) return
    const { catId, sourcePanelId } = JSON.parse(data)
    if (sourcePanelId === targetPanelId) return 

    // Remove from source
    if (sourcePanelId !== 'available') {
        const sourcePanel = localPanels.value.find(p => p.id === sourcePanelId)
        if (sourcePanel) sourcePanel.categories = sourcePanel.categories.filter(c => c !== catId)
    }

    // Add to target
    if (targetPanelId !== 'available') {
        const targetPanel = localPanels.value.find(p => p.id === targetPanelId)
        if (targetPanel) targetPanel.categories.push(catId)
    }
    
    draggedItem.value = null
}

const addCategoryToPanel = (catId: string, panelId: string) => {
    const panel = localPanels.value.find(p => p.id === panelId)
    if (panel && !panel.categories.includes(catId)) panel.categories.push(catId)
}
</script>

<template>
  <main class="flex-1 bg-terminal-dark overflow-y-auto">
    <div class="max-w-[1600px] mx-auto p-12 pb-32">
      <!-- Header -->
      <div class="flex items-center justify-between mb-12">
        <div class="space-y-1">
          <div class="flex items-center gap-3 text-terminal-accent mb-2">
            <SettingsIcon class="w-5 h-5" />
            <span class="text-xs font-bold uppercase tracking-widest">Configuration</span>
          </div>
          <h1 class="text-4xl font-bold text-terminal-highlight tracking-tight">System Settings</h1>
          <p class="text-terminal-text/50">Manage your chip library and dashboard panels.</p>
        </div>
        
        <div class="flex items-center gap-4">
          <NuxtLink to="/dashboard" class="px-4 py-2 text-sm font-medium text-terminal-text hover:text-terminal-highlight transition-colors flex items-center gap-2">
            <ArrowLeft class="w-4 h-4" /> Back to Dashboard
          </NuxtLink>
          <div class="h-8 w-px bg-terminal-gray/30 mx-2"></div>
          <button
            data-testid="save-configuration-btn"
            @click="handleSaveConfiguration"
            :disabled="!canSaveConfiguration"
            class="px-8 py-2.5 bg-terminal-highlight text-terminal-black font-bold rounded-lg hover:bg-white transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Save class="w-4 h-4" /> {{ isSaving ? 'Saving Configuration...' : 'Save Configuration' }}
          </button>
        </div>
      </div>

      <div class="mb-10 bg-terminal-black/40 border border-terminal-gray rounded-2xl p-6 space-y-4">
        <div class="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 class="text-sm font-bold uppercase tracking-[0.15em] text-terminal-highlight">Connected Journals</h2>
            <p class="text-xs text-terminal-text/50 mt-1">
              {{ isDemoOrGuest ? 'Live Demo Sandbox (changes are not written to user spreadsheets).' : 'Switch between your saved Google Sheet Journals or unlink entries from your list.' }}
            </p>
          </div>
          <button
            v-if="needsReauth"
            @click="reauthenticate"
            class="px-4 py-2 text-xs font-bold rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 transition-colors"
          >
            Re-authenticate with Google
          </button>
        </div>

        <div v-if="needsJournalSetup && !needsReauth" class="p-4 rounded-xl bg-terminal-black/60 border border-dashed border-terminal-gray text-xs text-terminal-text/70">
          No active Journal connected yet. Connect or Create a Journal below to start tracking trades.
        </div>

        <div v-else-if="journals.length > 0" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          <div
            v-for="journal in journals"
            :key="journal.id"
            class="p-3 rounded-xl border bg-terminal-black flex items-center justify-between gap-3"
            :class="journal.id === activeJournalId ? 'border-terminal-accent/60' : 'border-terminal-gray/60'"
          >
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <span class="text-sm font-semibold text-terminal-highlight truncate">{{ journal.title }}</span>
                <span
                  v-if="journal.id === activeJournalId"
                  class="text-[10px] px-1.5 py-0.5 rounded bg-terminal-accent/15 text-terminal-accent font-bold uppercase"
                >
                  Active
                </span>
              </div>
              <p class="text-[10px] text-terminal-text/40 font-mono truncate">{{ journal.id }}</p>
            </div>

            <div v-if="mode === 'user'" class="flex items-center gap-1.5 flex-shrink-0">
              <button
                v-if="journal.id !== activeJournalId"
                :data-testid="`switch-journal-${journal.id}`"
                :disabled="!canPersist || isSwitchingJournal"
                @click="handleSwitchJournal(journal.id)"
                class="px-2.5 py-1 text-[11px] font-semibold rounded bg-terminal-accent/15 hover:bg-terminal-accent/25 text-terminal-accent border border-terminal-accent/30 disabled:opacity-40"
              >
                Switch
              </button>
              <button
                :data-testid="`unlink-journal-${journal.id}`"
                :disabled="!canPersist || isSwitchingJournal"
                @click="handleUnlinkJournal(journal.id)"
                class="p-1.5 rounded text-terminal-text/50 hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-40"
                title="Unlink from Journals list (does not delete spreadsheet)"
              >
                <Trash2 class="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        <div
          v-if="mode === 'user' && !needsReauth"
          data-testid="settings-journal-provisioning"
          class="pt-4 border-t border-terminal-gray/30 space-y-3"
        >
          <h3 class="text-xs font-bold uppercase tracking-wider text-terminal-highlight">
            Connect or Create a Journal
          </h3>
          <JournalProvisioningForm />
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
        <!-- Sidebar: Selection Pool & Library CRUD -->
        <div class="lg:col-span-4 sticky top-12 space-y-6">
          <div class="bg-terminal-black/40 border border-terminal-gray rounded-2xl overflow-hidden">
            <div class="p-6 border-b border-terminal-gray bg-terminal-black/50">
                <h3 class="text-[10px] font-bold uppercase tracking-[0.2em] text-terminal-text/40 mb-4 flex items-center gap-2">
                    <Library class="w-4 h-4" /> Chip Categories Library
                </h3>
                <div class="flex gap-2">
                    <input 
                        v-model="newCategoryName"
                        @keyup.enter="addCategory"
                        placeholder="New category name..."
                        class="flex-1 bg-terminal-black border border-terminal-gray rounded-lg px-3 py-2 text-xs text-terminal-highlight outline-none focus:border-terminal-accent transition-all"
                    />
                    <button @click="addCategory" class="p-2 bg-terminal-accent text-terminal-black rounded-lg hover:bg-white transition-all">
                        <Plus class="w-4 h-4" />
                    </button>
                </div>
            </div>
            
            <div class="p-4 space-y-2 max-h-[60vh] overflow-y-auto custom-scrollbar">
              <div 
                  v-for="cat in localChips" 
                  :key="cat.id"
                  class="bg-terminal-black border border-terminal-gray rounded-xl overflow-hidden transition-all"
                  :class="editingCategoryId === cat.id ? 'ring-1 ring-terminal-accent' : ''"
              >
                  <!-- Header -->
                  <div 
                    class="p-3 flex items-center justify-between group cursor-pointer"
                    @click="editingCategoryId = editingCategoryId === cat.id ? null : cat.id"
                  >
                    <div class="flex items-center gap-3 truncate">
                        <div 
                            draggable="true" 
                            @dragstart="onDragStart($event, cat.id, 'available')"
                            class="p-1 hover:bg-terminal-gray/20 rounded cursor-grab"
                            @click.stop
                        >
                            <GripVertical class="w-3.5 h-3.5 text-terminal-text/30" />
                        </div>
                        <span class="text-sm font-medium truncate" :class="availableCategories.includes(cat.id) ? 'text-terminal-highlight' : 'text-terminal-text/40'">
                            {{ cat.id }}
                        </span>
                    </div>
                    <div class="flex items-center gap-2">
                        <span class="text-[9px] font-bold text-terminal-text/30 px-1.5 py-0.5 bg-terminal-gray/10 rounded-full border border-terminal-gray/20">
                            {{ cat.values.length }}
                        </span>
                        <ChevronDown v-if="editingCategoryId === cat.id" class="w-4 h-4 text-terminal-text/40" />
                        <ChevronRight v-else class="w-4 h-4 text-terminal-text/20 group-hover:text-terminal-text/40" />
                    </div>
                  </div>

                  <!-- Edit Section -->
                  <div v-if="editingCategoryId === cat.id" class="p-4 pt-0 border-t border-terminal-gray/30 bg-terminal-black/50 space-y-4">
                    <div class="pt-4 space-y-3">
                        <h4 class="text-[9px] font-bold uppercase tracking-widest text-terminal-text/40">Manage Chips</h4>
                        <div class="flex flex-wrap gap-1.5">
                            <div v-for="val in cat.values" :key="val" class="inline-flex items-center gap-1.5 px-2 py-1 bg-terminal-gray/20 rounded-md border border-terminal-gray/30 group/val">
                                <span class="text-[11px] text-terminal-text">{{ val }}</span>
                                <button @click="removeValueFromCategory(cat.id, val)" class="text-terminal-text/20 hover:text-rose-400">
                                    <X class="w-3 h-3" />
                                </button>
                            </div>
                        </div>
                        <div class="flex gap-2">
                            <input 
                                v-model="newValueInputs[cat.id]"
                                @keyup.enter="addValueToCategory(cat.id)"
                                placeholder="Add option..."
                                class="flex-1 bg-terminal-dark border border-terminal-gray rounded-lg px-2 py-1.5 text-xs text-terminal-text outline-none focus:border-terminal-accent"
                            />
                            <button @click="addValueToCategory(cat.id)" class="p-1.5 bg-terminal-gray/20 hover:bg-terminal-accent hover:text-terminal-black rounded-lg transition-all">
                                <Plus class="w-4 h-4" />
                            </button>
                        </div>
                    </div>

                    <div class="pt-4 border-t border-terminal-gray/20 flex justify-between items-center">
                        <div class="flex gap-1">
                            <button 
                                v-for="panel in localPanels" 
                                :key="panel.id"
                                @click="addCategoryToPanel(cat.id, panel.id)"
                                class="px-2 py-1 rounded bg-terminal-accent/10 border border-terminal-accent/30 text-terminal-accent text-[8px] font-bold uppercase hover:bg-terminal-accent hover:text-terminal-black transition-all"
                            >
                                Add to {{ panel.title.slice(0, 10) }}...
                            </button>
                        </div>
                        <button
                            @click="removeCategoryFromLibrary(cat.id)"
                            :data-testid="`delete-library-category-${cat.id}`"
                            class="p-1.5 text-terminal-text/20 hover:text-rose-400 hover:bg-rose-400/10 rounded-lg transition-all"
                            title="Delete Category"
                        >
                            <Trash2 class="w-4 h-4" />
                        </button>
                    </div>
                  </div>
              </div>
              
              <div v-if="localChips.length === 0" class="flex flex-col items-center justify-center py-12 text-center opacity-20">
                <Check class="w-6 h-6 mb-2" />
                <p class="text-[10px] font-bold uppercase tracking-widest">Library is empty</p>
              </div>
            </div>
          </div>
          
          <div class="p-6 bg-indigo-500/5 border border-indigo-500/20 rounded-2xl flex items-start gap-4">
            <div class="p-2 bg-indigo-500/20 rounded-lg">
                <ExternalLink class="w-4 h-4 text-indigo-300" />
            </div>
            <div class="space-y-1">
                <h4 class="text-xs font-bold text-indigo-200">Unified Configuration Sync</h4>
                <p class="text-[11px] text-indigo-200/60 leading-relaxed">
                    {{ isDemoOrGuest
                      ? 'Demo/Guest mode updates your configuration in-memory without writing to Google Sheets.'
                      : 'Click "Save Configuration" to sync tag categories, panel layouts, form visibility, and checklists together.' }}
                </p>
            </div>
          </div>
        </div>

        <!-- Main: Panels Editor -->
        <div class="lg:col-span-8 space-y-8">
          <div class="flex justify-between items-center mb-4">
            <h3 class="text-xs font-bold uppercase tracking-[0.2em] text-terminal-text/40 flex items-center gap-2">
                <Layers class="w-4 h-4" /> Active Panels Configuration
            </h3>
            <button 
              @click="addPanel" 
              class="px-4 py-2 bg-terminal-gray/20 hover:bg-terminal-accent/20 border border-terminal-gray/30 hover:border-terminal-accent/50 rounded-lg text-xs font-bold uppercase tracking-widest text-terminal-text hover:text-terminal-accent transition-all flex items-center gap-2"
            >
              <Plus class="w-4 h-4" /> Add New Panel
            </button>
          </div>

          <TransitionGroup name="list">
            <div 
              v-for="panel in localPanels" 
              :key="panel.id" 
              data-testid="panel-config"
              class="p-8 rounded-2xl border-2 border-dashed transition-all duration-300 relative group"
              :class="draggedItem ? 'border-terminal-accent/30 bg-terminal-accent/5' : 'border-terminal-gray/30 bg-terminal-black/20'"
              @dragover.prevent
              @drop="onDrop($event, panel.id)"
            >
                <div class="flex items-center justify-between mb-8">
                  <div class="flex items-center gap-4 flex-1">
                    <div class="p-2 bg-terminal-black border border-terminal-gray rounded-lg group-hover:border-terminal-accent transition-colors">
                      <Layers class="w-4 h-4 text-terminal-highlight" />
                    </div>
                    <input 
                      v-model="panel.title" 
                      class="bg-transparent border-b border-transparent hover:border-terminal-gray focus:border-terminal-accent text-xl font-bold text-terminal-highlight outline-none px-1 py-0.5 transition-all w-full max-w-md"
                      placeholder="Panel Title..."
                    />
                  </div>
                  
                  <button 
                    @click="removePanel(panel.id)" 
                    class="p-2 text-terminal-text/20 hover:text-rose-400 hover:bg-rose-400/10 rounded-lg transition-all opacity-0 group-hover:opacity-100"
                    title="Delete Panel"
                  >
                    <Trash2 class="w-5 h-5" />
                  </button>
                </div>

                <div v-if="panel.categories.length === 0" class="py-12 text-center border border-terminal-gray/10 rounded-xl bg-black/20">
                    <p class="text-sm text-terminal-text/30 italic">Drag categories from your Library here.</p>
                </div>
                
                <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <TransitionGroup name="list">
                    <div 
                        v-for="catId in panel.categories" 
                        :key="catId"
                        draggable="true"
                        data-testid="category-item"
                        @dragstart="onDragStart($event, catId, panel.id)"
                        class="p-4 bg-terminal-black border border-terminal-gray rounded-xl cursor-grab active:cursor-grabbing flex items-center gap-4 hover:border-indigo-500/50 group transition-all"
                    >
                        <GripVertical class="w-4 h-4 text-terminal-text/20 group-hover:text-terminal-text/50" />
                        <span class="text-sm font-medium flex-1">{{ catId }}</span>
                        <button 
                            @click="removeCategory(catId, panel.id)" 
                            data-testid="remove-category-btn"
                            class="p-1.5 text-terminal-text/20 hover:text-rose-400 hover:bg-rose-400/10 rounded-md transition-all"
                        >
                            <X class="w-4 h-4" />
                        </button>
                    </div>
                  </TransitionGroup>
                </div>
            </div>
          </TransitionGroup>

          <div v-if="localPanels.length === 0" class="py-24 text-center border-2 border-dashed border-terminal-gray/20 rounded-2xl opacity-30 flex flex-col items-center gap-4">
            <Layers class="w-12 h-12 opacity-50" />
            <div>
              <p class="text-lg font-medium">No panels configured.</p>
              <p class="text-sm">Assign categories from your library to start building your dashboard.</p>
            </div>
            <button 
              @click="addPanel" 
              class="mt-4 px-6 py-2 bg-terminal-accent/20 hover:bg-terminal-accent/40 border border-terminal-accent/50 rounded-lg text-sm font-bold uppercase tracking-widest text-terminal-accent transition-all flex items-center gap-2"
            >
              <Plus class="w-4 h-4" /> Create First Panel
            </button>
          </div>

          <div class="pt-12 mt-12 border-t border-terminal-gray/30">
            <div class="flex justify-between items-center mb-8">
              <h3 class="text-xs font-bold uppercase tracking-[0.2em] text-terminal-text/40 flex items-center gap-2">
                  <Layers class="w-4 h-4" /> Trade Form Preferences
              </h3>
            </div>
            <div class="grid grid-cols-2 md:grid-cols-3 gap-4 p-8 border border-terminal-gray/30 rounded-2xl bg-terminal-black/20">
              <label v-for="cat in localChips" :key="cat.id" class="relative flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all hover:bg-terminal-gray/10 group" :class="localTradeFormChips.includes(cat.id) ? 'border-terminal-accent/30 bg-terminal-accent/5' : 'border-terminal-gray/20 bg-terminal-black/30'">
                <input type="checkbox" :value="cat.id" v-model="localTradeFormChips" class="sr-only" />
                <div class="w-4 h-4 rounded border flex items-center justify-center transition-colors group-hover:border-terminal-accent" :class="localTradeFormChips.includes(cat.id) ? 'bg-terminal-accent/20 border-terminal-accent' : 'border-terminal-gray/50'">
                  <div v-if="localTradeFormChips.includes(cat.id)" class="w-2 h-2 rounded-sm bg-terminal-accent"></div>
                </div>
                <span class="text-sm font-medium">{{ cat.id }}</span>
              </label>
            </div>
          </div>

          <div class="pt-12 mt-12 border-t border-terminal-gray/30">
            <div class="flex justify-between items-center mb-8">
              <h3 class="text-xs font-bold uppercase tracking-[0.2em] text-terminal-text/40 flex items-center gap-2">
                  <Check class="w-4 h-4" /> Checklist & Tiers Configuration
              </h3>
            </div>
            <SettingsChecklist
              :categories="localConfig.categories"
              :strategy-checklists="localConfig.strategyChecklists"
              :persist-checklist="handleSaveChecklist"
            />
          </div>

        </div>
      </div>
    </div>
  </main>
</template>

<style scoped>
.list-move, .list-enter-active, .list-leave-active { transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1); }
.list-enter-from, .list-leave-to { opacity: 0; transform: scale(0.95); }
.custom-scrollbar::-webkit-scrollbar { width: 4px; }
.custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: #334155; border-radius: 10px; }
.custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #475569; }
</style>