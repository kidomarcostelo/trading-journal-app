<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { X, ChevronLeft, ChevronRight, Image as ImageIcon } from 'lucide-vue-next'
import type { Trade } from '~/types'
import { getPnLClass } from '~/utils/tradeUpdates'
import { resolveMediaPreviewUrl } from '~/utils/mediaUrls'

const props = defineProps<{
  trades: Partial<Trade>[]
  initialIndex: number
  isOpen: boolean
}>()

const emit = defineEmits(['close'])

const currentIndex = ref(props.initialIndex)
const imageMode = ref<'before' | 'after'>('before')

watch(() => props.isOpen, (newVal) => {
  if (newVal) {
    currentIndex.value = props.initialIndex
    imageMode.value = (currentTrade.value.beforePictures || []).length > 0 ? 'before' : 'after'
  }
})

const currentTrade = computed<Partial<Trade>>(() => props.trades[currentIndex.value] || {})

const hasNext = computed(() => currentIndex.value < props.trades.length - 1)
const hasPrev = computed(() => currentIndex.value > 0)

const nextTrade = () => { if (hasNext.value) currentIndex.value++ }
const prevTrade = () => { if (hasPrev.value) currentIndex.value-- }
const closeModal = () => emit('close')

const handleKeydown = (e: KeyboardEvent) => {
  if (!props.isOpen) return
  if (e.key === 'ArrowRight') nextTrade()
  if (e.key === 'ArrowLeft') prevTrade()
  if (e.key === 'Escape') closeModal()
}

onMounted(() => window.addEventListener('keydown', handleKeydown))
onUnmounted(() => window.removeEventListener('keydown', handleKeydown))

const activeImage = computed(() => {
  const before = currentTrade.value.beforePictures || []
  const after = currentTrade.value.afterPictures || []

  if (imageMode.value === 'before' && before.length > 0) return resolveMediaPreviewUrl(before[0])
  if (imageMode.value === 'after' && after.length > 0) return resolveMediaPreviewUrl(after[0])
  const fallback = before[0] || after[0]
  return fallback ? resolveMediaPreviewUrl(fallback) : null
})

const hasBothImages = computed(() => {
  return (currentTrade.value.beforePictures || []).length > 0 && (currentTrade.value.afterPictures || []).length > 0
})

const tradeTags = computed(() => {
  const tags: { category: string; values: string[] }[] = []

  if (currentTrade.value.tags) {
    for (const [category, values] of Object.entries(currentTrade.value.tags)) {
      if (values && values.length > 0) {
        tags.push({ category, values })
      }
    }
  }
  if (currentTrade.value.mentalCategory) {
    tags.push({ category: 'Mental Game Category', values: [currentTrade.value.mentalCategory] })
  }
  if (currentTrade.value.mentalGame?.length) {
    tags.push({ category: 'Mental Game', values: currentTrade.value.mentalGame })
  }
  if (currentTrade.value.tacticalCategory) {
    tags.push({ category: 'Tactical Skill Category', values: [currentTrade.value.tacticalCategory] })
  }
  if (currentTrade.value.tacticalSkill?.length) {
    tags.push({ category: 'Tactical Skill', values: currentTrade.value.tacticalSkill })
  }

  return tags
})

const journals = computed(() => {
  const entries: Array<{ title: string; text: string }> = []
  const fields: Array<[string, string | undefined]> = [
    ['Before Journal', currentTrade.value.beforeJournal],
    ['During Journal', currentTrade.value.duringJournal],
    ['After Journal', currentTrade.value.afterJournal],
    ['Review Journal', currentTrade.value.reviewJournal],
  ]

  for (const [title, text] of fields) {
    if (text && text.trim()) {
      entries.push({ title, text })
    }
  }
  return entries
})
</script>

<template>
  <Teleport to="body">
    <div v-if="isOpen" class="fixed inset-0 z-50 flex bg-black/95 backdrop-blur-sm">
      <button @click="closeModal" class="absolute top-6 right-6 z-50 p-2 bg-black/50 hover:bg-white/10 border border-white/10 rounded-full text-white/70 hover:text-white transition-colors">
        <X class="w-6 h-6" />
      </button>

      <div class="absolute inset-y-0 left-0 w-24 flex items-center justify-start px-4 z-40">
        <button
          @click="prevTrade"
          :class="['p-4 rounded-full bg-black/50 border border-white/10 text-white transition-all', hasPrev ? 'hover:bg-white/20 hover:scale-110 cursor-pointer' : 'opacity-20 cursor-not-allowed']"
        >
          <ChevronLeft class="w-8 h-8" />
        </button>
      </div>
      <div class="absolute inset-y-0 right-0 w-24 flex items-center justify-end px-4 z-40 pointer-events-none">
        <button
          @click="nextTrade"
          style="pointer-events: auto;"
          :class="['p-4 rounded-full bg-black/50 border border-white/10 text-white transition-all', hasNext ? 'hover:bg-white/20 hover:scale-110 cursor-pointer' : 'opacity-20 cursor-not-allowed']"
        >
          <ChevronRight class="w-8 h-8" />
        </button>
      </div>

      <div class="flex w-full h-full p-8 pt-12 pb-12 px-24 gap-8">
        <!-- Left Panel: Images (65%) -->
        <div class="w-[65%] h-full flex flex-col relative rounded-2xl overflow-hidden bg-terminal-dark border border-terminal-gray/30 shadow-2xl">
          <div v-if="hasBothImages" class="absolute top-6 left-1/2 -translate-x-1/2 z-20 flex bg-black/60 backdrop-blur-md p-1 rounded-lg border border-white/10">
            <button
              @click="imageMode = 'before'"
              :class="['px-6 py-2 rounded-md text-sm font-bold uppercase tracking-widest transition-all', imageMode === 'before' ? 'bg-terminal-highlight text-black' : 'text-white/50 hover:text-white']"
            >
              Before
            </button>
            <button
              @click="imageMode = 'after'"
              :class="['px-6 py-2 rounded-md text-sm font-bold uppercase tracking-widest transition-all', imageMode === 'after' ? 'bg-terminal-highlight text-black' : 'text-white/50 hover:text-white']"
            >
              After
            </button>
          </div>

          <img v-if="activeImage" :src="activeImage" class="w-full h-full object-contain bg-black/50" />
          <div v-else class="w-full h-full flex flex-col items-center justify-center text-white/20 bg-black/50">
            <ImageIcon class="w-16 h-16 opacity-20 mb-4" />
            <span class="text-sm font-bold uppercase tracking-[0.2em] opacity-40">No Image Available</span>
          </div>
        </div>

        <!-- Right Panel: Info (35%) -->
        <div class="w-[35%] h-full flex flex-col bg-terminal-dark/80 border border-terminal-gray/30 rounded-2xl overflow-hidden shadow-2xl">
          <div class="p-6 border-b border-terminal-gray/30 bg-terminal-black/40 shrink-0">
            <div class="flex justify-between items-start mb-2">
              <div>
                <h2 class="text-3xl font-bold text-terminal-highlight">{{ currentTrade.pair || 'Unknown Pair' }}</h2>
                <p class="text-xs text-terminal-text/50 font-mono mt-1">{{ currentTrade.date || currentTrade.createdAt }}</p>
              </div>
              <div :class="['px-4 py-2 rounded-lg border text-lg font-bold font-mono', getPnLClass(currentTrade, 'modal')]">
                {{ currentTrade.pnl ?? '0' }}
              </div>
            </div>
            <div class="flex gap-4 mt-4">
              <span v-if="currentTrade.direction" class="text-xs font-bold uppercase tracking-widest text-terminal-text/70">
                <span class="opacity-50">Direction:</span> {{ currentTrade.direction }}
              </span>
              <span v-if="currentTrade.status" class="text-xs font-bold uppercase tracking-widest text-terminal-text/70">
                <span class="opacity-50">Status:</span> {{ currentTrade.status }}
              </span>
            </div>
          </div>

          <div class="flex-1 overflow-y-auto p-6 space-y-8 custom-scrollbar">
            <div v-if="tradeTags.length > 0" class="space-y-4">
              <div v-for="tagGroup in tradeTags" :key="tagGroup.category" class="space-y-2">
                <h4 class="text-[10px] font-bold text-terminal-text/40 uppercase tracking-widest">{{ tagGroup.category }}</h4>
                <div class="flex flex-wrap gap-2">
                  <span v-for="val in tagGroup.values" :key="val" class="px-2.5 py-1 bg-terminal-accent/10 border border-terminal-accent/30 text-terminal-accent rounded-md text-xs font-medium">
                    {{ val }}
                  </span>
                </div>
              </div>
            </div>

            <div class="space-y-6 pt-4 border-t border-terminal-gray/20">
              <div v-for="journal in journals" :key="journal.title" class="space-y-2">
                <h4 class="text-[10px] font-bold text-terminal-highlight uppercase tracking-[0.2em] flex items-center gap-2">
                  <div class="w-1.5 h-1.5 rounded-full bg-terminal-accent"></div>
                  {{ journal.title }}
                </h4>
                <div class="p-4 bg-terminal-black/30 border border-terminal-gray/20 rounded-xl">
                  <p class="text-sm text-terminal-text/90 leading-relaxed whitespace-pre-wrap">{{ journal.text }}</p>
                </div>
              </div>

              <div v-if="journals.length === 0" class="text-center py-8 opacity-30 border border-dashed border-terminal-gray/30 rounded-xl">
                <span class="text-xs font-bold uppercase tracking-widest">No Journal Entries</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.custom-scrollbar::-webkit-scrollbar {
  width: 6px;
}
.custom-scrollbar::-webkit-scrollbar-track {
  background: transparent;
}
.custom-scrollbar::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.1);
  border-radius: 10px;
}
.custom-scrollbar::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.2);
}
</style>
