<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Image as ImageIcon, ExternalLink, FileText, X } from 'lucide-vue-next'
import { useScreenshotUpload } from '~/composables/useScreenshotUpload'
import type { Trade, TradePatch } from '~/types'
import { resolveMediaPreviewUrl, sanitizeSafeMediaUrl } from '~/utils/mediaUrls'

const props = defineProps<{
  trade: Partial<Trade>
}>()

const emit = defineEmits<{
  (e: 'update', data: TradePatch): void
}>()

const {
  canUploadMedia,
  isUploading,
  uploadError,
  uploadFiles,
  extractClipboardImageFiles,
} = useScreenshotUpload()

const newBeforeImage = ref('')
const newAfterImage = ref('')
const currentBeforeIndex = ref(0)
const currentAfterIndex = ref(0)
const fullscreenImage = ref<string | null>(null)
const dragOverTarget = ref<'before' | 'after' | null>(null)
const beforeFileInput = ref<HTMLInputElement | null>(null)
const afterFileInput = ref<HTMLInputElement | null>(null)

const form = ref<Partial<Trade>>({ ...props.trade })

watch(() => props.trade, (newVal, oldVal) => {
  if (newVal) {
    form.value = { ...newVal }
  }
  if (!oldVal || newVal?.id !== oldVal.id) {
    currentBeforeIndex.value = 0
    currentAfterIndex.value = 0
  }
}, { immediate: true, deep: true })

const updateJournal = (key: 'beforeJournal' | 'duringJournal' | 'afterJournal', value: string) => {
  form.value[key] = value
  emit('update', { [key]: value })
}

const beforeImages = computed(() => props.trade.beforePictures || [])
const afterImages = computed(() => props.trade.afterPictures || [])

watch(() => beforeImages.value.length, (len) => {
  if (len === 0) {
    currentBeforeIndex.value = 0
  } else if (currentBeforeIndex.value >= len) {
    currentBeforeIndex.value = len - 1
  }
})

watch(() => afterImages.value.length, (len) => {
  if (len === 0) {
    currentAfterIndex.value = 0
  } else if (currentAfterIndex.value >= len) {
    currentAfterIndex.value = len - 1
  }
})

const appendImagesToTrade = (type: 'before' | 'after', urls: string[]) => {
  if (urls.length === 0) return
  const existing = type === 'before' ? beforeImages.value : afterImages.value
  const merged = [...existing]
  for (const url of urls) {
    if (!merged.includes(url)) {
      merged.push(url)
    }
  }
  if (merged.length === existing.length) return

  const field = type === 'before' ? 'beforePictures' : 'afterPictures'
  form.value[field] = merged
  emit('update', { [field]: merged })

  if (type === 'before') {
    currentBeforeIndex.value = merged.length - 1
  } else {
    currentAfterIndex.value = merged.length - 1
  }
}

const addImage = (type: 'before' | 'after') => {
  const url = (type === 'before' ? newBeforeImage.value : newAfterImage.value).trim()
  if (!url) return

  appendImagesToTrade(type, [url])
  if (type === 'before') {
    newBeforeImage.value = ''
  } else {
    newAfterImage.value = ''
  }
}

const handleFileUpload = async (files: FileList | File[] | null | undefined, type: 'before' | 'after') => {
  if (isUploading.value) return
  const urls = await uploadFiles(files, { tradeId: props.trade.id, kind: type })
  appendImagesToTrade(type, urls)
}

const handleFileInputChange = (event: Event, type: 'before' | 'after') => {
  const input = event.target as HTMLInputElement
  void handleFileUpload(input.files, type)
  input.value = ''
}

const handleDrop = (event: DragEvent, type: 'before' | 'after') => {
  dragOverTarget.value = null
  if (!canUploadMedia.value || isUploading.value) return
  void handleFileUpload(event.dataTransfer?.files, type)
}

const handlePaste = (event: ClipboardEvent, type: 'before' | 'after') => {
  const imageFiles = extractClipboardImageFiles(event.clipboardData)
  if (imageFiles.length === 0 || !canUploadMedia.value || isUploading.value) return
  event.preventDefault()
  event.stopPropagation()
  void handleFileUpload(imageFiles, type)
}

const removeImage = (type: 'before' | 'after') => {
  const currentImages = [...(type === 'before' ? beforeImages.value : afterImages.value)]
  const index = type === 'before' ? currentBeforeIndex.value : currentAfterIndex.value
  currentImages.splice(index, 1)

  const field = type === 'before' ? 'beforePictures' : 'afterPictures'
  form.value[field] = currentImages
  emit('update', { [field]: currentImages })

  if (type === 'before') {
    if (currentBeforeIndex.value >= currentImages.length) {
      currentBeforeIndex.value = Math.max(0, currentImages.length - 1)
    }
  } else {
    if (currentAfterIndex.value >= currentImages.length) {
      currentAfterIndex.value = Math.max(0, currentImages.length - 1)
    }
  }
}

const nextImage = (type: 'before' | 'after') => {
  if (type === 'before') {
    currentBeforeIndex.value = (currentBeforeIndex.value + 1) % beforeImages.value.length
  } else {
    currentAfterIndex.value = (currentAfterIndex.value + 1) % afterImages.value.length
  }
}

const prevImage = (type: 'before' | 'after') => {
  if (type === 'before') {
    currentBeforeIndex.value = (currentBeforeIndex.value - 1 + beforeImages.value.length) % beforeImages.value.length
  } else {
    currentAfterIndex.value = (currentAfterIndex.value - 1 + afterImages.value.length) % afterImages.value.length
  }
}

const openOriginal = (url: string) => {
  const safeUrl = sanitizeSafeMediaUrl(url)
  if (safeUrl) {
    window.open(safeUrl, '_blank', 'noopener,noreferrer')
  }
}
</script>

<template>
  <div class="space-y-8">
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-8">
      <!-- Before Column -->
      <div class="space-y-4">
        <div class="flex items-center justify-between">
          <h4 class="text-xs font-bold text-terminal-highlight uppercase tracking-wider flex items-center gap-2">
            <span class="w-1.5 h-1.5 rounded-full bg-terminal-accent"></span>
            Before / Setup
          </h4>
          <span class="text-[10px] text-terminal-text/40" v-if="beforeImages.length > 0">
            {{ currentBeforeIndex + 1 }} / {{ beforeImages.length }}
          </span>
        </div>

        <div
          data-testid="before-dropzone"
          tabindex="0"
          @dragover.prevent="canUploadMedia && (dragOverTarget = 'before')"
          @dragleave="dragOverTarget = null"
          @drop.prevent="handleDrop($event, 'before')"
          @paste="handlePaste($event, 'before')"
          class="space-y-3 rounded-lg transition-all outline-none"
          :class="dragOverTarget === 'before' ? 'ring-2 ring-terminal-accent/60 bg-terminal-accent/5' : ''"
        >
          <div v-if="beforeImages.length > 0" class="relative group border border-terminal-gray rounded-lg overflow-hidden bg-terminal-black flex items-center justify-center min-h-[200px]">
            <img
              :key="beforeImages[currentBeforeIndex]"
              :src="resolveMediaPreviewUrl(beforeImages[currentBeforeIndex])"
              class="w-full h-auto block cursor-pointer"
              alt="Before Setup"
              @click="fullscreenImage = beforeImages[currentBeforeIndex]"
            />

          <div v-if="beforeImages.length > 1" class="absolute inset-0 flex items-center justify-between p-2 pointer-events-none">
            <button
              @click.stop="prevImage('before')"
              class="p-1.5 bg-black/40 text-white rounded-full hover:bg-black/80 pointer-events-auto transition-all opacity-40 group-hover:opacity-100"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
            </button>

            <button
              @click.stop="nextImage('before')"
              class="p-1.5 bg-black/40 text-white rounded-full hover:bg-black/80 pointer-events-auto transition-all opacity-40 group-hover:opacity-100"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
            </button>
          </div>

          <div v-if="beforeImages.length > 1" class="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-1.5 p-1.5 bg-black/20 backdrop-blur-sm rounded-full opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              v-for="(imgUrl, i) in beforeImages"
              :key="i"
              @click="currentBeforeIndex = i"
              class="w-1.5 h-1.5 rounded-full transition-all"
              :class="currentBeforeIndex === i ? 'bg-terminal-accent w-3' : 'bg-white/40 hover:bg-white/60'"
            ></button>
          </div>

          <div class="absolute top-2 right-2 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              @click="openOriginal(beforeImages[currentBeforeIndex])"
              class="p-1.5 bg-black/60 text-white rounded-md hover:bg-black/80"
              title="Open Original"
            >
              <ExternalLink class="w-4 h-4" />
            </button>
            <button
              @click="removeImage('before')"
              class="p-1.5 bg-rose-500/80 text-white rounded-md hover:bg-rose-500"
              title="Remove Image"
            >
              <X class="w-4 h-4" />
            </button>
          </div>
          </div>
          <div v-else class="h-48 border border-dashed border-terminal-gray rounded-lg flex flex-col items-center justify-center text-terminal-text/30 px-4 text-center">
            <ImageIcon class="w-8 h-8 mb-2 opacity-50" />
            <span class="text-[10px] uppercase font-medium">No Before Images</span>
            <span v-if="canUploadMedia" class="text-[10px] text-terminal-text/40 mt-1">Drop image here or press Ctrl+V to upload to Drive</span>
          </div>

          <div class="flex gap-2">
            <input
              v-model="newBeforeImage"
              data-testid="before-url-input"
              @keydown.enter.prevent="addImage('before')"
              @paste.stop="handlePaste($event, 'before')"
              type="text"
              :placeholder="canUploadMedia ? 'Paste image URL or Ctrl+V image...' : 'Paste external image URL...'"
              class="flex-1 bg-terminal-black border border-terminal-gray rounded-md px-3 py-1.5 text-xs text-terminal-text focus:border-terminal-accent outline-none"
            />
            <button
              @click="addImage('before')"
              class="px-3 py-1.5 bg-terminal-gray/20 hover:bg-terminal-gray/40 border border-terminal-gray rounded-md text-xs font-medium text-terminal-highlight transition-colors"
            >
              Add
            </button>
            <template v-if="canUploadMedia">
              <input
                ref="beforeFileInput"
                data-testid="before-file-input"
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp,image/gif"
                class="hidden"
                @change="handleFileInputChange($event, 'before')"
              />
              <button
                type="button"
                data-testid="before-upload-btn"
                :disabled="isUploading"
                @click="beforeFileInput?.click()"
                class="px-3 py-1.5 bg-terminal-accent/15 hover:bg-terminal-accent/25 border border-terminal-accent/40 rounded-md text-xs font-semibold text-terminal-accent transition-colors disabled:opacity-50"
              >
                Upload
              </button>
            </template>
          </div>
        </div>

        <!-- Before Journal -->
        <div class="bg-terminal-black/40 border border-terminal-gray/50 rounded-lg p-4 focus-within:border-terminal-accent/50 transition-colors">
          <div class="flex items-center gap-2 mb-2 text-terminal-highlight/60">
            <FileText class="w-3 h-3" />
            <span class="text-[10px] uppercase font-bold tracking-widest">Before Journal</span>
          </div>
          <textarea
            :value="form.beforeJournal || ''"
            @input="updateJournal('beforeJournal', ($event.target as HTMLTextAreaElement).value)"
            rows="6"
            class="w-full bg-transparent border-none outline-none text-sm text-terminal-text placeholder-terminal-text/20 resize-y font-sans leading-relaxed"
            placeholder="Add your pre-trade analysis here..."
          ></textarea>
        </div>
      </div>

      <!-- After Column -->
      <div class="space-y-4">
        <div class="flex items-center justify-between">
          <h4 class="text-xs font-bold text-terminal-highlight uppercase tracking-wider flex items-center gap-2">
            <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
            After / Result
          </h4>
          <span class="text-[10px] text-terminal-text/40" v-if="afterImages.length > 0">
            {{ currentAfterIndex + 1 }} / {{ afterImages.length }}
          </span>
        </div>

        <div
          data-testid="after-dropzone"
          tabindex="0"
          @dragover.prevent="canUploadMedia && (dragOverTarget = 'after')"
          @dragleave="dragOverTarget = null"
          @drop.prevent="handleDrop($event, 'after')"
          @paste="handlePaste($event, 'after')"
          class="space-y-3 rounded-lg transition-all outline-none"
          :class="dragOverTarget === 'after' ? 'ring-2 ring-emerald-500/60 bg-emerald-500/5' : ''"
        >
          <div v-if="afterImages.length > 0" class="relative group border border-terminal-gray rounded-lg overflow-hidden bg-terminal-black flex items-center justify-center min-h-[200px]">
            <img
              :key="afterImages[currentAfterIndex]"
              :src="resolveMediaPreviewUrl(afterImages[currentAfterIndex])"
              class="w-full h-auto block cursor-pointer"
              alt="After Result"
              @click="fullscreenImage = afterImages[currentAfterIndex]"
            />

          <div v-if="afterImages.length > 1" class="absolute inset-0 flex items-center justify-between p-2 pointer-events-none">
            <button
              @click.stop="prevImage('after')"
              class="p-1.5 bg-black/40 text-white rounded-full hover:bg-black/80 pointer-events-auto transition-all opacity-40 group-hover:opacity-100"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
            </button>

            <button
              @click.stop="nextImage('after')"
              class="p-1.5 bg-black/40 text-white rounded-full hover:bg-black/80 pointer-events-auto transition-all opacity-40 group-hover:opacity-100"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
            </button>
          </div>

          <div v-if="afterImages.length > 1" class="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-1.5 p-1.5 bg-black/20 backdrop-blur-sm rounded-full opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              v-for="(imgUrl, i) in afterImages"
              :key="i"
              @click="currentAfterIndex = i"
              class="w-1.5 h-1.5 rounded-full transition-all"
              :class="currentAfterIndex === i ? 'bg-emerald-500 w-3' : 'bg-white/40 hover:bg-white/60'"
            ></button>
          </div>

          <div class="absolute top-2 right-2 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              @click="openOriginal(afterImages[currentAfterIndex])"
              class="p-1.5 bg-black/60 text-white rounded-md hover:bg-black/80"
              title="Open Original"
            >
              <ExternalLink class="w-4 h-4" />
            </button>
            <button
              @click="removeImage('after')"
              class="p-1.5 bg-rose-500/80 text-white rounded-md hover:bg-rose-500"
              title="Remove Image"
            >
              <X class="w-4 h-4" />
            </button>
          </div>
          </div>
          <div v-else class="h-48 border border-dashed border-terminal-gray rounded-lg flex flex-col items-center justify-center text-terminal-text/30 px-4 text-center">
            <ImageIcon class="w-8 h-8 mb-2 opacity-50" />
            <span class="text-[10px] uppercase font-medium">No After Images</span>
            <span v-if="canUploadMedia" class="text-[10px] text-terminal-text/40 mt-1">Drop image here or press Ctrl+V to upload to Drive</span>
          </div>

          <div class="flex gap-2">
            <input
              v-model="newAfterImage"
              data-testid="after-url-input"
              @keydown.enter.prevent="addImage('after')"
              @paste.stop="handlePaste($event, 'after')"
              type="text"
              :placeholder="canUploadMedia ? 'Paste image URL or Ctrl+V image...' : 'Paste external image URL...'"
              class="flex-1 bg-terminal-black border border-terminal-gray rounded-md px-3 py-1.5 text-xs text-terminal-text focus:border-terminal-accent outline-none"
            />
            <button
              @click="addImage('after')"
              class="px-3 py-1.5 bg-terminal-gray/20 hover:bg-terminal-gray/40 border border-terminal-gray rounded-md text-xs font-medium text-terminal-highlight transition-colors"
            >
              Add
            </button>
            <template v-if="canUploadMedia">
              <input
                ref="afterFileInput"
                data-testid="after-file-input"
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp,image/gif"
                class="hidden"
                @change="handleFileInputChange($event, 'after')"
              />
              <button
                type="button"
                data-testid="after-upload-btn"
                :disabled="isUploading"
                @click="afterFileInput?.click()"
                class="px-3 py-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 rounded-md text-xs font-semibold text-emerald-400 transition-colors disabled:opacity-50"
              >
                Upload
              </button>
            </template>
          </div>
        </div>

        <!-- After Journal -->
        <div class="bg-terminal-black/40 border border-terminal-gray/50 rounded-lg p-4 focus-within:border-emerald-500/30 transition-colors">
          <div class="flex items-center gap-2 mb-2 text-terminal-highlight/60">
            <FileText class="w-3 h-3" />
            <span class="text-[10px] uppercase font-bold tracking-widest">After Journal</span>
          </div>
          <textarea
            :value="form.afterJournal || ''"
            @input="updateJournal('afterJournal', ($event.target as HTMLTextAreaElement).value)"
            rows="6"
            class="w-full bg-transparent border-none outline-none text-sm text-terminal-text placeholder-terminal-text/20 resize-y font-sans leading-relaxed"
            placeholder="Review the outcome here..."
          ></textarea>
        </div>
      </div>
    </div>

    <div v-if="uploadError" class="text-xs text-rose-400 font-medium">
      {{ uploadError }}
    </div>
    <div v-else-if="!canUploadMedia" class="text-[11px] text-terminal-text/50">
      Drive upload is disabled in Demo/Guest mode — paste external image URLs above.
    </div>

    <!-- During Journal (Full Width) -->
    <div class="bg-terminal-black/40 border border-terminal-gray/50 rounded-lg p-6 focus-within:border-terminal-accent/50 transition-colors">
      <div class="flex items-center gap-2 mb-3 text-terminal-highlight/60">
        <FileText class="w-4 h-4" />
        <span class="text-[10px] uppercase font-bold tracking-widest">During Journal</span>
      </div>
      <textarea
        :value="form.duringJournal || ''"
        @input="updateJournal('duringJournal', ($event.target as HTMLTextAreaElement).value)"
        rows="4"
        class="w-full bg-transparent border-none outline-none text-sm text-terminal-text placeholder-terminal-text/20 resize-y font-sans leading-relaxed"
        placeholder="Notes on execution, emotions, or management..."
      ></textarea>
    </div>
  </div>

  <!-- Fullscreen Image Modal -->
  <transition name="fade">
    <div
      v-if="fullscreenImage"
      class="fixed inset-0 z-30 bg-black/90 backdrop-blur-md flex items-center justify-center p-4 sm:p-8 cursor-zoom-out"
      @click="fullscreenImage = null"
    >
      <img :src="resolveMediaPreviewUrl(fullscreenImage)" class="max-w-full max-h-full object-contain rounded-lg shadow-2xl" />
      <button
        class="absolute top-6 right-6 p-2 bg-white/10 hover:bg-white/20 rounded-full text-white transition-colors"
        @click.stop="fullscreenImage = null"
      >
        <X class="w-6 h-6" />
      </button>

      <div class="absolute bottom-6 left-1/2 -translate-x-1/2 px-4 py-2 bg-black/60 text-white/60 text-xs rounded-full backdrop-blur-sm pointer-events-none">
        Click anywhere to close
      </div>
    </div>
  </transition>
</template>

<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
