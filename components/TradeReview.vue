<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import TradeScreenshots from './TradeScreenshots.vue'
import CollapsibleSection from './CollapsibleSection.vue'
import Combobox from './Combobox.vue'
import { FileText } from 'lucide-vue-next'
import type { ChipCategory, Trade, TradePatch } from '~/types'

const props = defineProps<{
  trade: Partial<Trade>
  config: ChipCategory[]
}>()

const emit = defineEmits<{
  (e: 'update', data: TradePatch): void
}>()

const form = ref<Partial<Trade>>({ ...props.trade })

watch(() => props.trade, (newVal) => {
  form.value = { ...newVal }
}, { immediate: true, deep: true })

const updateField = <K extends keyof TradePatch>(key: K, value: TradePatch[K]) => {
  Object.assign(form.value, { [key]: value })
  emit('update', { [key]: value } as TradePatch)
}

const findCategory = (candidates: string[]) => {
  return props.config.find(c =>
    candidates.some(cand => c.id.toLowerCase() === cand.toLowerCase())
  )
}

const mentalCategoryConfig = computed(() => findCategory(['Mental Game Category', 'Mental Category', 'Game']))

const mentalGameOptions = computed(() => {
  const selectedCat = form.value.mentalCategory
  if (!selectedCat) return []

  const val = String(selectedCat).toUpperCase()
  let lookup = ''
  if (val.includes('C')) lookup = 'Mental C-Game'
  else if (val.includes('B')) lookup = 'Mental B-Game'
  else if (val.includes('A')) lookup = 'Mental A-Game'

  if (!lookup) return []
  const cat = findCategory([lookup])
  return cat ? cat.values : []
})

const tacticalCategoryConfig = computed(() => findCategory(['Tactical Skill Category', 'Tactical Category', 'Game']))

const tacticalSkillOptions = computed(() => {
  const selectedCat = form.value.tacticalCategory
  if (!selectedCat) return []

  const val = String(selectedCat).toUpperCase()
  let lookup = ''
  if (val.includes('C')) lookup = 'Tactical C-Game'
  else if (val.includes('B')) lookup = 'Tactical B-Game'
  else if (val.includes('A')) lookup = 'Tactical A-Game'

  if (!lookup) return []
  const cat = findCategory([lookup, lookup.replace('Game', 'Skill')])
  return cat ? cat.values : []
})

const handleScreenshotsUpdate = (data: TradePatch) => {
  Object.assign(form.value, data)
  emit('update', data)
}
</script>

<template>
  <div class="space-y-6 pb-12">
    <!-- Grading Section -->
    <CollapsibleSection title="Review Grading">
      <div class="grid grid-cols-1 md:grid-cols-2 gap-8">
        <!-- Mental Game -->
        <div class="space-y-4">
          <h3 class="text-[10px] font-bold text-terminal-highlight uppercase tracking-widest border-b border-terminal-gray/30 pb-2 mb-4">Mental Game</h3>

          <div v-if="mentalCategoryConfig">
            <label class="block text-[10px] font-bold text-terminal-text/50 uppercase mb-2">Category (A/B/C)</label>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="opt in mentalCategoryConfig.values"
                :key="opt"
                @click="updateField('mentalCategory', opt)"
                class="px-3 py-1.5 rounded-md text-xs font-medium border transition-all"
                :class="form.mentalCategory === opt
                  ? 'bg-violet-500/20 border-violet-500 text-violet-300'
                  : 'bg-terminal-black border-terminal-gray text-terminal-text hover:border-terminal-text/40'"
              >
                {{ opt }}
              </button>
            </div>
          </div>

          <div>
            <Combobox
              label="Specific Mental Leak/Strength"
              :options="mentalGameOptions"
              :modelValue="form.mentalGame || []"
              @update:modelValue="(val) => updateField('mentalGame', Array.isArray(val) ? val : [])"
              :multiple="true"
            />
          </div>
        </div>

        <!-- Tactical Skill -->
        <div class="space-y-4">
          <h3 class="text-[10px] font-bold text-terminal-highlight uppercase tracking-widest border-b border-terminal-gray/30 pb-2 mb-4">Tactical Skill</h3>

          <div v-if="tacticalCategoryConfig">
            <label class="block text-[10px] font-bold text-terminal-text/50 uppercase mb-2">Category (A/B/C)</label>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="opt in tacticalCategoryConfig.values"
                :key="opt"
                @click="updateField('tacticalCategory', opt)"
                class="px-3 py-1.5 rounded-md text-xs font-medium border transition-all"
                :class="form.tacticalCategory === opt
                  ? 'bg-blue-500/20 border-blue-500 text-blue-300'
                  : 'bg-terminal-black border-terminal-gray text-terminal-text hover:border-terminal-text/40'"
              >
                {{ opt }}
              </button>
            </div>
          </div>

          <div>
            <Combobox
              label="Specific Tactical Leak/Strength"
              :options="tacticalSkillOptions"
              :modelValue="form.tacticalSkill || []"
              @update:modelValue="(val) => updateField('tacticalSkill', Array.isArray(val) ? val : [])"
              :multiple="true"
            />
          </div>
        </div>
      </div>
    </CollapsibleSection>

    <!-- Reused Screenshot/Journal Component -->
    <TradeScreenshots
      :trade="form"
      @update="handleScreenshotsUpdate"
    />

    <!-- Review Journal (Full Width) -->
    <div class="bg-terminal-black border border-terminal-gray rounded-lg p-6 hover:border-terminal-gray/50 focus-within:border-terminal-accent/50 transition-all">
      <div class="flex items-center gap-2 mb-3 text-terminal-highlight/60">
        <FileText class="w-4 h-4" />
        <span class="text-[10px] uppercase font-bold tracking-widest">Review Journal</span>
      </div>
      <textarea
        :value="form.reviewJournal || ''"
        @input="updateField('reviewJournal', ($event.target as HTMLTextAreaElement).value)"
        rows="8"
        class="w-full bg-transparent border-none outline-none text-sm text-terminal-text placeholder-terminal-text/20 resize-y font-sans leading-relaxed transition-all"
        placeholder="Final reflections, takeaways, or post-mortem analysis..."
      ></textarea>
    </div>
  </div>
</template>
