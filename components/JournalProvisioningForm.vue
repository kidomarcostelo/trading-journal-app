<script setup lang="ts">
import { ref, watch } from 'vue'
import { useSessionContext, type JournalProvisioningTab } from '~/composables/useSessionContext'
import { getHttpErrorMessage, getHttpErrorStatus } from '~/utils/httpErrors'

const props = withDefaults(
  defineProps<{
    initialMode?: JournalProvisioningTab
  }>(),
  {
    initialMode: 'create',
  }
)

const emit = defineEmits<{
  completed: []
}>()

const {
  canPersist,
  isSwitchingJournal,
  attachJournal,
  initializeJournal,
  createJournal,
} = useSessionContext()

const activeMode = ref<JournalProvisioningTab>(props.initialMode)
const titleInput = ref('')
const sheetLinkInput = ref('')
const errorMessage = ref('')
const needsOverwriteConfirm = ref(false)

watch(
  () => props.initialMode,
  (nextMode) => {
    activeMode.value = nextMode
    errorMessage.value = ''
    needsOverwriteConfirm.value = false
  }
)

watch(sheetLinkInput, () => {
  if (needsOverwriteConfirm.value) {
    needsOverwriteConfirm.value = false
  }
  if (errorMessage.value) {
    errorMessage.value = ''
  }
})

const selectMode = (nextMode: JournalProvisioningTab) => {
  activeMode.value = nextMode
  errorMessage.value = ''
  needsOverwriteConfirm.value = false
}

const handleSubmit = async (forceOverwrite = false) => {
  if (!canPersist.value || isSwitchingJournal.value) return
  errorMessage.value = ''

  try {
    let ok = false
    if (activeMode.value === 'create') {
      ok = await createJournal(titleInput.value)
    } else if (activeMode.value === 'initialize') {
      ok = await initializeJournal(sheetLinkInput.value, forceOverwrite)
    } else {
      ok = await attachJournal(sheetLinkInput.value)
    }

    if (ok) {
      titleInput.value = ''
      sheetLinkInput.value = ''
      needsOverwriteConfirm.value = false
      emit('completed')
    }
  } catch (err: unknown) {
    if (activeMode.value === 'initialize' && !forceOverwrite && getHttpErrorStatus(err) === 409) {
      needsOverwriteConfirm.value = true
      errorMessage.value = ''
      return
    }
    errorMessage.value = getHttpErrorMessage(err, 'Failed to provision Journal.')
  }
}
</script>

<template>
  <form @submit.prevent="handleSubmit(false)" class="space-y-4">
    <div class="flex flex-wrap gap-2">
      <button
        type="button"
        data-testid="tab-create-journal"
        @click="selectMode('create')"
        class="px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors"
        :class="activeMode === 'create' ? 'bg-terminal-accent text-terminal-black border-terminal-accent' : 'bg-terminal-black border-terminal-gray text-terminal-text/70 hover:text-terminal-highlight'"
      >
        Create New Journal
      </button>
      <button
        type="button"
        data-testid="tab-initialize-journal"
        @click="selectMode('initialize')"
        class="px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors"
        :class="activeMode === 'initialize' ? 'bg-terminal-accent text-terminal-black border-terminal-accent' : 'bg-terminal-black border-terminal-gray text-terminal-text/70 hover:text-terminal-highlight'"
      >
        Initialize Sheet Link
      </button>
      <button
        type="button"
        data-testid="tab-attach-journal"
        @click="selectMode('attach')"
        class="px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors"
        :class="activeMode === 'attach' ? 'bg-terminal-accent text-terminal-black border-terminal-accent' : 'bg-terminal-black border-terminal-gray text-terminal-text/70 hover:text-terminal-highlight'"
      >
        Attach Existing Link
      </button>
    </div>

    <div v-if="activeMode === 'create'" class="space-y-3">
      <p class="text-xs text-terminal-text/60">
        Create a fresh Google Spreadsheet in your Drive initialized with canonical 0-trade headers, default tags, and checklists.
      </p>
      <input
        v-model="titleInput"
        data-testid="journal-title-input"
        type="text"
        placeholder="Journal title (e.g. 2026 Futures Account)"
        class="w-full bg-terminal-black border border-terminal-gray rounded-lg px-3 py-2 text-xs text-terminal-highlight focus:border-terminal-accent outline-none"
      />
    </div>

    <div v-else class="space-y-3">
      <p class="text-xs text-terminal-text/60">
        <template v-if="activeMode === 'initialize'">
          Prepare an empty Google Spreadsheet with canonical 0-trade Master headers, Chips, and Settings. Existing populated sheets require confirmation.
        </template>
        <template v-else>
          Attach an existing Trading Journal spreadsheet without modifying Master headers or trade rows (only missing Chips/Settings tabs are added).
        </template>
      </p>
      <input
        v-model="sheetLinkInput"
        data-testid="journal-link-input"
        type="text"
        placeholder="Paste Google Sheets URL or spreadsheet ID..."
        class="w-full bg-terminal-black border border-terminal-gray rounded-lg px-3 py-2 text-xs font-mono text-terminal-highlight focus:border-terminal-accent outline-none"
      />
    </div>

    <div
      v-if="needsOverwriteConfirm"
      data-testid="overwrite-confirm-box"
      class="p-3 rounded-lg bg-amber-500/10 border border-amber-500/40 text-xs text-amber-200 space-y-2"
    >
      <p class="font-semibold">This spreadsheet's Master tab already contains trade rows.</p>
      <p class="text-amber-200/80">Initializing will clear Master rows and reset canonical headers to 0 trades.</p>
      <div class="flex items-center gap-2">
        <button
          type="button"
          data-testid="confirm-overwrite-btn"
          :disabled="isSwitchingJournal"
          @click="handleSubmit(true)"
          class="px-3 py-1.5 rounded-md bg-amber-500 text-terminal-black font-bold hover:bg-amber-400 transition-colors disabled:opacity-50"
        >
          Confirm Overwrite (0 Trades)
        </button>
        <button
          type="button"
          @click="needsOverwriteConfirm = false"
          class="px-3 py-1.5 rounded-md border border-terminal-gray text-terminal-text/70 hover:text-terminal-highlight"
        >
          Cancel
        </button>
      </div>
    </div>

    <p v-if="errorMessage" data-testid="journal-provisioning-error" class="text-xs text-rose-400 font-medium">
      {{ errorMessage }}
    </p>

    <div class="flex justify-end">
      <button
        type="submit"
        data-testid="journal-submit-btn"
        :disabled="!canPersist || isSwitchingJournal"
        @click.prevent="handleSubmit(false)"
        class="px-4 py-2 rounded-lg bg-terminal-accent hover:bg-white text-terminal-black text-xs font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {{ isSwitchingJournal ? 'Working...' : activeMode === 'create' ? 'Create Journal' : activeMode === 'initialize' ? 'Initialize Journal' : 'Attach Journal' }}
      </button>
    </div>
  </form>
</template>
