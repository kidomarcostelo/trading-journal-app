<script setup lang="ts">
import { computed, ref } from 'vue'
import { Filter } from 'lucide-vue-next'
import type { ChipCategory } from '~/types'
import type { ChipFilterSelection, ChipMatchMode } from '~/composables/useTrades'

const props = defineProps<{
  categories: ChipCategory[]
  selectedChips: ChipFilterSelection
  matchMode: ChipMatchMode
}>()

const emit = defineEmits<{
  (e: 'toggle', category: string, value: string): void
  (e: 'update:matchMode', mode: ChipMatchMode): void
  (e: 'clear'): void
}>()

const isOpen = ref(false)

const visibleCategories = computed(() =>
  (props.categories || []).filter(cat => Array.isArray(cat.values) && cat.values.length > 0)
)

const activeEntries = computed(() => {
  const list: { category: string; value: string }[] = []
  for (const [category, values] of Object.entries(props.selectedChips || {})) {
    for (const value of values || []) {
      const trimmed = String(value || '').trim()
      if (trimmed) {
        list.push({ category, value: trimmed })
      }
    }
  }
  return list
})

const isChipSelected = (category: string, value: string): boolean => {
  return Boolean(props.selectedChips?.[category]?.includes(value))
}
</script>

<template>
  <div v-if="visibleCategories.length > 0 || activeEntries.length > 0" class="flex flex-col gap-2">
    <div class="flex items-center justify-between gap-2">
      <button
        type="button"
        data-testid="chip-filter-toggle"
        @click="isOpen = !isOpen"
        class="flex items-center gap-1.5 px-2 py-1 rounded border text-xs transition-colors"
        :class="
          activeEntries.length > 0 || isOpen
            ? 'bg-terminal-accent/10 border-terminal-accent/40 text-terminal-highlight'
            : 'bg-terminal-black border-terminal-gray/30 text-terminal-text/80 hover:border-terminal-gray/50'
        "
      >
        <Filter class="w-3 h-3 text-terminal-accent" />
        <span>Chips</span>
        <span
          v-if="activeEntries.length > 0"
          class="px-1.5 py-0.2 rounded-full bg-terminal-accent text-terminal-black text-[10px] font-bold leading-tight"
        >
          {{ activeEntries.length }}
        </span>
      </button>

      <div class="flex items-center gap-1">
        <div
          class="inline-flex rounded border border-terminal-gray/30 bg-terminal-black overflow-hidden"
          role="group"
          aria-label="Chip match mode"
        >
          <button
            type="button"
            data-testid="chip-match-and"
            @click="emit('update:matchMode', 'AND')"
            :title="'Match all selected chips (AND)'"
            class="px-1.5 py-0.5 text-[10px] font-bold tracking-wider transition-colors"
            :class="
              matchMode === 'AND'
                ? 'bg-terminal-accent text-terminal-black'
                : 'text-terminal-text/60 hover:text-terminal-highlight'
            "
          >
            AND
          </button>
          <button
            type="button"
            data-testid="chip-match-or"
            @click="emit('update:matchMode', 'OR')"
            :title="'Match any selected chip (OR)'"
            class="px-1.5 py-0.5 text-[10px] font-bold tracking-wider transition-colors"
            :class="
              matchMode === 'OR'
                ? 'bg-terminal-accent text-terminal-black'
                : 'text-terminal-text/60 hover:text-terminal-highlight'
            "
          >
            OR
          </button>
        </div>

        <button
          v-if="activeEntries.length > 0"
          type="button"
          data-testid="chip-filter-clear"
          @click="emit('clear')"
          class="px-1.5 py-0.5 text-[10px] text-terminal-text/60 hover:text-terminal-highlight transition-colors"
        >
          Clear
        </button>
      </div>
    </div>

    <!-- Active chip summary badges when collapsed -->
    <div v-if="!isOpen && activeEntries.length > 0" class="flex flex-wrap gap-1">
      <button
        v-for="item in activeEntries"
        :key="`${item.category}-${item.value}`"
        type="button"
        :data-testid="`active-chip-${item.category}-${item.value}`"
        @click="emit('toggle', item.category, item.value)"
        class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-terminal-accent/15 border border-terminal-accent/40 text-terminal-highlight hover:border-rose-400/60 transition-colors"
        :title="`Remove ${item.category}: ${item.value}`"
      >
        <span class="text-terminal-text/60">{{ item.category }}:</span>
        <span>{{ item.value }}</span>
        <span aria-hidden="true" class="text-terminal-text/50">×</span>
      </button>
    </div>

    <!-- Expandable chip selector drawer -->
    <div
      v-if="isOpen"
      class="p-2.5 bg-terminal-dark/70 border border-terminal-gray/30 rounded-lg max-h-56 overflow-y-auto space-y-2.5"
    >
      <div v-for="category in visibleCategories" :key="category.id" class="space-y-1">
        <div class="text-[10px] uppercase tracking-widest font-bold text-terminal-text/50">
          {{ category.id }}
        </div>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="option in category.values"
            :key="option"
            type="button"
            @click="emit('toggle', category.id, option)"
            class="px-2 py-0.5 rounded-full text-[11px] border transition-colors"
            :class="
              isChipSelected(category.id, option)
                ? 'bg-terminal-accent/20 border-terminal-accent text-terminal-accent font-medium'
                : 'bg-terminal-black border-terminal-gray/40 text-terminal-text/75 hover:border-terminal-accent/50'
            "
          >
            {{ option }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
