<script setup lang="ts">
import { ref, reactive, computed, watch } from 'vue'
import type { ChipCategory, NewTradeInput } from '~/types'
import { Loader2, Image as ImageIcon } from 'lucide-vue-next'
import { useScreenshotUpload } from '~/composables/useScreenshotUpload'
import { useJournalConfiguration } from '~/composables/useJournalConfiguration'
import { useSessionContext } from '~/composables/useSessionContext'
import { getHttpErrorMessage, getHttpErrorStatus } from '~/utils/httpErrors'
import { resolveMediaPreviewUrl, sanitizeSafeMediaUrl } from '~/utils/mediaUrls'

const props = defineProps<{
  config?: ChipCategory[]
}>()

const emit = defineEmits(['success'])

const {
  categories: storeCategories,
  visibleTradeFormChips,
  loadConfiguration,
} = useJournalConfiguration()
const {
  canPersist,
  isDemoOrGuest,
  needsReauth,
  needsJournalSetup,
  markReauthRequired,
} = useSessionContext()
const {
  canUploadMedia,
  isUploading,
  uploadError,
  uploadFiles,
  extractClipboardImageFiles,
} = useScreenshotUpload()

const categories = computed(() => props.config ?? storeCategories.value)

const statusOptions = computed(() => {
  const cat = categories.value?.find(c => c.id.toLowerCase() === 'status')
  const options = cat ? [...cat.values] : ['Open', 'Closed', 'Cancelled', 'Missed']
  if (form.status && !options.includes(form.status)) {
    options.push(form.status)
  }
  return options
})

const directionOptions = computed(() => {
  const dirCat = categories.value?.find(c => ['direction', 'action'].includes(c.id.toLowerCase()))
  return dirCat ? dirCat.values : ['Long', 'Short']
})

const marketOptions = computed(() => {
  const marketCat = categories.value?.find(c => c.id.toLowerCase() === 'market')
  return marketCat ? marketCat.values : ['Forex', 'Crypto', 'Indices', 'Stocks', 'Commodities']
})

const createInitialForm = () => ({
  pair: '',
  direction: 'Long',
  market: '',
  status: 'Open',
  risk: '',
  pnl: '',
  mae: '',
  mfe: '',
  beforePictures: [] as string[],
  beforeJournal: '',
})

const form = reactive(createInitialForm())
const beforePictureUrlInput = ref('')
const activePreviewIndex = ref(0)
const isPreviewDragging = ref(false)
const fileInputRef = ref<HTMLInputElement | null>(null)
const tags = reactive<Record<string, string[]>>({})

const visibleCategories = computed(() => visibleTradeFormChips.value)

watch([categories, visibleCategories], ([newCats, visible]) => {
  const allowedIds = new Set(
    newCats
      .filter(cat => visible.some(allowed => cat.id.toLowerCase() === allowed.toLowerCase()))
      .map(cat => cat.id)
  )

  for (const id of allowedIds) {
    if (!tags[id]) tags[id] = []
  }

  for (const existingKey of Object.keys(tags)) {
    if (!allowedIds.has(existingKey)) {
      delete tags[existingKey]
    }
  }
}, { immediate: true })

const pairCategory = computed(() => {
  return categories.value?.find(c => ['pairs', 'pair'].includes(c.id.toLowerCase()))
})

const filteredCategories = computed(() => {
  return categories.value?.filter(cat =>
    visibleCategories.value.some(allowed => cat.id.toLowerCase() === allowed.toLowerCase())
  ) || []
})

const getCategoryColor = (catId: string) => {
  const id = catId.toLowerCase()
  if (id.includes('strategies')) return 'primary'
  if (id.includes('price action')) return 'info'
  if (id.includes('intention')) return 'success'
  return 'neutral'
}

const isSubmitting = ref(false)
const message = ref({ text: '', type: '' })

const activePreviewUrl = computed(() => form.beforePictures[activePreviewIndex.value] || '')
const safeActivePreviewUrl = computed(() => sanitizeSafeMediaUrl(activePreviewUrl.value))

const appendBeforePictures = (urls: string[]) => {
  if (urls.length === 0) return
  const merged = [...form.beforePictures]
  for (const url of urls) {
    if (!merged.includes(url)) {
      merged.push(url)
    }
  }
  form.beforePictures = merged
  activePreviewIndex.value = form.beforePictures.length - 1
}

const addBeforePictureUrl = () => {
  const url = beforePictureUrlInput.value.trim()
  if (!url) return
  if (!form.beforePictures.includes(url)) {
    appendBeforePictures([url])
  }
  beforePictureUrlInput.value = ''
}

const removeBeforePicture = (index: number) => {
  form.beforePictures = form.beforePictures.filter((_, i) => i !== index)
  if (activePreviewIndex.value >= form.beforePictures.length) {
    activePreviewIndex.value = Math.max(0, form.beforePictures.length - 1)
  }
}

const uploadBeforeFiles = async (files: FileList | File[] | null | undefined) => {
  if (isUploading.value) return
  const urls = await uploadFiles(files, { kind: 'before' })
  appendBeforePictures(urls)
}

const handleFileInputChange = (event: Event) => {
  const input = event.target as HTMLInputElement
  void uploadBeforeFiles(input.files)
  input.value = ''
}

const handlePreviewDrop = (event: DragEvent) => {
  isPreviewDragging.value = false
  if (!canUploadMedia.value || isUploading.value) return
  void uploadBeforeFiles(event.dataTransfer?.files)
}

const handleBeforePaste = (event: ClipboardEvent) => {
  const imageFiles = extractClipboardImageFiles(event.clipboardData)
  if (imageFiles.length === 0 || !canUploadMedia.value || isUploading.value) return
  event.preventDefault()
  event.stopPropagation()
  void uploadBeforeFiles(imageFiles)
}

const toNumberOrUndefined = (val: string | number) => {
  if (val === '' || val === null || val === undefined) return undefined
  const num = Number(val)
  return isNaN(num) ? undefined : num
}

const submitTrade = async () => {
  if (needsReauth.value) {
    message.value = { text: 'Google session expired. Please re-authenticate before logging a trade.', type: 'error' }
    return
  }
  if (!isDemoOrGuest.value && needsJournalSetup.value) {
    message.value = { text: 'Connect or create a Journal in Settings before logging a trade.', type: 'error' }
    return
  }

  isSubmitting.value = true
  message.value = { text: '', type: '' }

  try {
    const selectedTags: Record<string, string[]> = {}
    Object.keys(tags).forEach(catId => {
      if (pairCategory.value && catId === pairCategory.value.id) return
      if (tags[catId].length > 0) {
        selectedTags[catId] = tags[catId]
      }
    })

    const pendingUrl = beforePictureUrlInput.value.trim()
    const beforePictures = pendingUrl && !form.beforePictures.includes(pendingUrl)
      ? [...form.beforePictures, pendingUrl]
      : [...form.beforePictures]

    const submittedPair = form.pair.trim()
    const payload: NewTradeInput = {
      pair: form.pair,
      direction: form.direction,
      market: form.market || undefined,
      status: form.status,
      risk: toNumberOrUndefined(form.risk),
      pnl: toNumberOrUndefined(form.pnl),
      mae: toNumberOrUndefined(form.mae),
      mfe: toNumberOrUndefined(form.mfe),
      beforePictures,
      beforeJournal: form.beforeJournal || undefined,
      tags: selectedTags,
    }

    const { data, error } = await useFetch('/api/trades', {
      method: 'POST',
      body: payload,
    })

    if (error.value) {
      if (getHttpErrorStatus(error.value) === 401) {
        markReauthRequired()
      }
      throw new Error(error.value.message || 'Failed to save trade')
    }

    if (canPersist.value && submittedPair && pairCategory.value) {
      const exists = pairCategory.value.values.some(v => v.trim().toLowerCase() === submittedPair.toLowerCase())
      if (!exists) {
        void loadConfiguration(true)
      }
    }

    message.value = {
      text: isDemoOrGuest.value
        ? 'Trade logged in Live Demo Sandbox (not saved to Google Sheets).'
        : 'Trade logged successfully!',
      type: 'success',
    }
    Object.assign(form, createInitialForm())
    beforePictureUrlInput.value = ''
    activePreviewIndex.value = 0
    Object.keys(tags).forEach(catId => {
      tags[catId] = []
    })
    emit('success', data.value)
  } catch (err: unknown) {
    if (getHttpErrorStatus(err) === 401) {
      markReauthRequired()
    }
    message.value = { text: getHttpErrorMessage(err, 'Failed to save trade'), type: 'error' }
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="bg-terminal-dark h-full">
    <form @submit.prevent="submitTrade" class="flex flex-col h-full">
      <div class="flex flex-1 min-h-0">
        <!-- Left: Inputs (40%) -->
        <div class="w-full md:w-[40%] p-8 space-y-6 border-r border-terminal-gray overflow-y-auto">
          <div v-if="pairCategory">
            <Combobox
              :label="pairCategory.id"
              :options="pairCategory.values"
              v-model="form.pair"
            />
          </div>
          <div v-else>
            <label class="block text-xs font-medium text-terminal-text/70 mb-1.5 ml-1 uppercase tracking-wider">Pair</label>
            <input
              v-model="form.pair"
              name="Pair"
              required
              class="w-full bg-terminal-black/50 border border-terminal-gray rounded-lg focus:border-terminal-accent focus:ring-1 focus:ring-terminal-accent/20 text-terminal-highlight px-3 py-2 outline-none font-mono text-sm placeholder-terminal-text/30"
              placeholder="e.g. BTC/USD"
            />
          </div>

          <!-- Direction, Market, Status -->
          <div class="grid grid-cols-3 gap-4">
            <div>
              <label class="block text-[10px] font-bold text-terminal-text/70 mb-1.5 ml-1 uppercase tracking-wider">Direction</label>
              <select v-model="form.direction" class="w-full appearance-none bg-terminal-black border border-terminal-gray/30 rounded px-2 py-1.5 text-xs text-terminal-text hover:border-terminal-gray/50 focus:border-terminal-accent focus:outline-none transition-colors cursor-pointer">
                <option v-for="option in directionOptions" :key="option" :value="option">{{ option }}</option>
              </select>
            </div>
            <div>
              <label class="block text-[10px] font-bold text-terminal-text/70 mb-1.5 ml-1 uppercase tracking-wider">Market</label>
              <select v-model="form.market" class="w-full appearance-none bg-terminal-black border border-terminal-gray/30 rounded px-2 py-1.5 text-xs text-terminal-text hover:border-terminal-gray/50 focus:border-terminal-accent focus:outline-none transition-colors cursor-pointer">
                <option value="" disabled>Select...</option>
                <option v-for="option in marketOptions" :key="option" :value="option">{{ option }}</option>
              </select>
            </div>
            <div>
              <label class="block text-[10px] font-bold text-terminal-text/70 mb-1.5 ml-1 uppercase tracking-wider">Status</label>
              <select v-model="form.status" class="w-full appearance-none bg-terminal-black border border-terminal-gray/30 rounded px-2 py-1.5 text-xs text-terminal-text hover:border-terminal-gray/50 focus:border-terminal-accent focus:outline-none transition-colors cursor-pointer">
                <option v-for="status in statusOptions" :key="status" :value="status">
                  {{ status }}
                </option>
              </select>
            </div>
          </div>

          <!-- Risk & PNL -->
          <div class="grid grid-cols-2 gap-4">
            <div>
              <label class="block text-[10px] font-bold text-terminal-text/70 mb-1.5 ml-1 uppercase tracking-wider">Risk</label>
              <input
                v-model="form.risk"
                type="number"
                step="any"
                placeholder="0.00"
                class="w-full bg-terminal-black border border-terminal-gray rounded-lg hover:border-terminal-gray/50 focus:border-terminal-accent focus:ring-1 focus:ring-terminal-accent/20 text-terminal-highlight px-3 py-2 outline-none font-mono text-sm transition-all"
              />
            </div>
            <div>
              <label class="block text-[10px] font-bold text-terminal-text/70 mb-1.5 ml-1 uppercase tracking-wider">PNL</label>
              <input
                v-model="form.pnl"
                type="number"
                step="any"
                placeholder="0.00"
                class="w-full bg-terminal-black border border-terminal-gray rounded-lg hover:border-terminal-gray/50 focus:border-terminal-accent focus:ring-1 focus:ring-terminal-accent/20 text-terminal-highlight px-3 py-2 outline-none font-mono text-sm transition-all"
              />
            </div>
          </div>

          <!-- MAE & MFE (Only show if closed) -->
          <div v-if="form.status === 'Closed'" class="grid grid-cols-2 gap-4 p-4 bg-terminal-black/30 border border-terminal-gray/30 rounded-xl animate-in fade-in slide-in-from-top-1 duration-300">
            <div>
              <label class="block text-[10px] font-bold text-terminal-text/40 mb-1.5 ml-1 uppercase tracking-widest">MAE (Adverse)</label>
              <input
                v-model="form.mae"
                type="number"
                step="any"
                placeholder="0.00"
                class="w-full bg-terminal-black/50 border border-terminal-gray/50 rounded-lg focus:border-rose-500/50 focus:ring-1 focus:ring-rose-500/10 text-rose-400 px-3 py-2 outline-none font-mono text-sm transition-all"
              />
            </div>
            <div>
              <label class="block text-[10px] font-bold text-terminal-text/40 mb-1.5 ml-1 uppercase tracking-widest">MFE (Favorable)</label>
              <input
                v-model="form.mfe"
                type="number"
                step="any"
                placeholder="0.00"
                class="w-full bg-terminal-black/50 border border-terminal-gray/50 rounded-lg focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/10 text-emerald-400 px-3 py-2 outline-none font-mono text-sm transition-all"
              />
            </div>
          </div>

          <!-- Before Pictures (Multi-image + Drive Upload) -->
          <div class="space-y-2">
            <label class="block text-xs font-medium text-terminal-text/70 mb-1.5 ml-1 uppercase tracking-wider flex items-center gap-2">
              <ImageIcon class="w-3.5 h-3.5" /> Before Pictures
              <span v-if="form.beforePictures.length > 0" class="text-[10px] font-mono text-terminal-accent">
                ({{ form.beforePictures.length }})
              </span>
            </label>
            <div class="flex gap-2">
              <input
                v-model="beforePictureUrlInput"
                data-testid="tradeform-url-input"
                @keydown.enter.prevent="addBeforePictureUrl"
                @paste="handleBeforePaste"
                class="flex-1 bg-terminal-black border border-terminal-gray rounded-lg hover:border-terminal-gray/50 focus:border-terminal-accent focus:ring-1 focus:ring-terminal-accent/20 text-terminal-highlight px-3 py-2 outline-none font-mono text-xs placeholder-terminal-text/30 transition-all"
                :placeholder="canUploadMedia ? 'Paste image URL or Ctrl+V image...' : 'Paste external image URL...'"
              />
              <button
                type="button"
                data-testid="tradeform-add-url-btn"
                @click="addBeforePictureUrl"
                class="px-3 py-2 bg-terminal-gray/20 hover:bg-terminal-gray/40 border border-terminal-gray rounded-lg text-xs font-medium text-terminal-highlight transition-colors"
              >
                Add
              </button>
              <template v-if="canUploadMedia">
                <input
                  ref="fileInputRef"
                  data-testid="tradeform-file-input"
                  type="file"
                  multiple
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  class="hidden"
                  @change="handleFileInputChange"
                />
                <button
                  type="button"
                  data-testid="tradeform-upload-btn"
                  :disabled="isUploading"
                  @click="fileInputRef?.click()"
                  class="px-3 py-2 bg-terminal-accent/15 hover:bg-terminal-accent/25 border border-terminal-accent/40 rounded-lg text-xs font-semibold text-terminal-accent transition-colors disabled:opacity-50"
                >
                  {{ isUploading ? 'Uploading...' : 'Upload' }}
                </button>
              </template>
            </div>
            <p v-if="uploadError" class="text-[11px] text-rose-400 font-medium">{{ uploadError }}</p>
            <p v-else-if="!canUploadMedia" class="text-[11px] text-terminal-text/50">
              Drive upload is disabled in Demo/Guest mode — paste external image URLs instead.
            </p>
          </div>

          <!-- Before Journal -->
          <div>
            <label class="block text-xs font-medium text-terminal-text/70 mb-1.5 ml-1 uppercase tracking-wider">Before Journal</label>
            <textarea
              v-model="form.beforeJournal"
              rows="6"
              class="w-full bg-terminal-black border border-terminal-gray rounded-lg hover:border-terminal-gray/50 focus:border-terminal-accent focus:ring-1 focus:ring-terminal-accent/20 text-terminal-highlight px-3 py-3 outline-none text-sm resize-none placeholder-terminal-text/30 leading-relaxed transition-all"
              placeholder="Analysis, setup details, and plan..."
            ></textarea>
          </div>

          <!-- Chips Section -->
          <div v-if="filteredCategories.length > 0" class="space-y-6 pt-6 border-t border-terminal-gray/50">
            <Combobox
              v-for="cat in filteredCategories"
              :key="cat.id"
              :label="cat.id"
              :options="cat.values"
              v-model="tags[cat.id]"
              :multiple="true"
              :color="getCategoryColor(cat.id)"
            />
          </div>
        </div>

        <!-- Right: Multi-Image Preview & Dropzone (60%) -->
        <div
          tabindex="0"
          data-testid="tradeform-dropzone"
          @dragover.prevent="canUploadMedia && (isPreviewDragging = true)"
          @dragleave="isPreviewDragging = false"
          @drop.prevent="handlePreviewDrop"
          @paste="handleBeforePaste"
          class="flex-1 bg-terminal-black flex flex-col justify-between relative group overflow-hidden outline-none transition-all"
          :class="isPreviewDragging ? 'ring-2 ring-inset ring-terminal-accent/70 bg-terminal-accent/5' : ''"
        >
          <div class="flex-1 flex items-center justify-center relative min-h-0">
            <img
              v-if="activePreviewUrl"
              :src="resolveMediaPreviewUrl(activePreviewUrl)"
              class="w-full h-full object-contain opacity-90 group-hover:opacity-100 transition-all duration-500"
              alt="Preview"
            />
            <div v-else class="flex flex-col items-center gap-3 text-terminal-text/25 text-center px-6">
              <div class="p-6 border-2 border-dashed border-terminal-gray/20 rounded-full">
                <ImageIcon class="w-12 h-12 opacity-20" />
              </div>
              <span class="text-xs uppercase font-bold tracking-[0.2em] opacity-40">Image Preview Area</span>
              <span v-if="canUploadMedia" class="text-[11px] text-terminal-text/40">
                Drag and drop PNG/JPEG/WEBP/GIF files or press Ctrl+V to upload directly to Google Drive
              </span>
            </div>

            <div v-if="activePreviewUrl" class="absolute top-4 right-4 flex items-center gap-2">
              <span class="px-2.5 py-1 bg-black/70 border border-white/10 rounded-md text-[10px] text-white font-mono">
                {{ activePreviewIndex + 1 }} / {{ form.beforePictures.length }}
              </span>
              <a
                v-if="safeActivePreviewUrl"
                :href="safeActivePreviewUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="px-2.5 py-1 bg-black/70 hover:bg-black/90 border border-white/10 rounded-md text-[10px] text-white font-semibold"
              >
                Open Original
              </a>
              <button
                type="button"
                data-testid="tradeform-remove-preview"
                @click="removeBeforePicture(activePreviewIndex)"
                class="px-2.5 py-1 bg-rose-500/80 hover:bg-rose-500 rounded-md text-[10px] text-white font-bold"
              >
                Remove
              </button>
            </div>
          </div>

          <div
            v-if="form.beforePictures.length > 1"
            class="flex items-center gap-2 px-4 py-3 border-t border-terminal-gray/40 bg-terminal-dark/70 overflow-x-auto"
          >
            <button
              v-for="(pic, idx) in form.beforePictures"
              :key="`${pic}-${idx}`"
              type="button"
              @click="activePreviewIndex = idx"
              class="relative w-14 h-10 rounded overflow-hidden border transition-all flex-shrink-0"
              :class="activePreviewIndex === idx ? 'border-terminal-accent ring-1 ring-terminal-accent' : 'border-terminal-gray opacity-60 hover:opacity-100'"
            >
              <img :src="resolveMediaPreviewUrl(pic)" class="w-full h-full object-cover" alt="Thumbnail" />
            </button>
          </div>
        </div>
      </div>

      <!-- Submit Footer -->
      <div class="flex items-center justify-between p-6 border-t border-terminal-gray bg-terminal-black/20">
        <div v-if="message.text" :class="message.type === 'success' ? 'text-emerald-400' : 'text-rose-400'" class="text-sm font-medium flex items-center gap-2">
          <span class="w-1.5 h-1.5 rounded-full" :class="message.type === 'success' ? 'bg-emerald-400' : 'bg-rose-400'"></span>
          {{ message.text }}
        </div>
        <div v-else></div>

        <button
          type="submit"
          :disabled="isSubmitting"
          class="bg-terminal-highlight hover:bg-white text-terminal-black border border-transparent font-bold py-2.5 px-8 rounded-lg shadow-lg hover:shadow-xl transition-all flex items-center gap-2 text-sm disabled:opacity-50 disabled:cursor-not-allowed uppercase tracking-wider"
        >
          <Loader2 v-if="isSubmitting" class="w-4 h-4 animate-spin" />
          {{ isSubmitting ? 'Saving...' : 'Confirm Entry' }}
        </button>
      </div>
    </form>
  </div>
</template>
