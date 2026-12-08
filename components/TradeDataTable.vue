<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import type { ChipCategory, Trade, TradePatch } from '~/types'

const props = defineProps<{
  trade: Partial<Trade>
  config?: ChipCategory[]
}>()

const emit = defineEmits<{
  (e: 'update', data: TradePatch): void
}>()

const form = ref<Partial<Trade>>({ ...props.trade })

watch(() => props.trade, (newTrade) => {
  form.value = { ...newTrade }
}, { deep: true })

const statusOptions = computed(() => {
  const cat = props.config?.find(c => c.id.toLowerCase() === 'status')
  const options = cat ? [...cat.values] : ['Open', 'Closed', 'Cancelled', 'Missed']
  if (form.value.status && !options.includes(form.value.status)) {
    options.push(form.value.status)
  }
  return options
})

const marketOptions = computed(() => {
  const cat = props.config?.find(c => c.id.toLowerCase() === 'market')
  return cat ? cat.values : ['Crypto', 'Forex', 'Indices', 'Stocks', 'Commodities']
})

const updateField = <K extends keyof TradePatch>(fieldKey: K, value: TradePatch[K]) => {
  Object.assign(form.value, { [fieldKey]: value })
  emit('update', { [fieldKey]: value } as TradePatch)
}
</script>

<template>
  <div class="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
    <!-- Direction -->
    <div class="flex flex-col gap-1">
      <label class="text-[10px] uppercase font-bold text-terminal-text/90 tracking-wider">Direction</label>
      <div class="flex bg-terminal-black border border-terminal-gray/30 rounded p-0.5 h-[34px]">
        <button
          @click="updateField('direction', 'Long')"
          class="flex-1 px-2 py-1 text-[10px] font-bold uppercase rounded transition-colors"
          :class="['long', 'buy'].includes(String(form.direction || '').toLowerCase()) ? 'bg-emerald-500/20 text-emerald-400' : 'text-terminal-text/40 hover:text-terminal-text'"
        >
          Long
        </button>
        <button
          @click="updateField('direction', 'Short')"
          class="flex-1 px-2 py-1 text-[10px] font-bold uppercase rounded transition-colors"
          :class="['short', 'sell'].includes(String(form.direction || '').toLowerCase()) ? 'bg-rose-500/20 text-rose-400' : 'text-terminal-text/40 hover:text-terminal-text'"
        >
          Short
        </button>
      </div>
    </div>

    <!-- Market -->
    <div class="flex flex-col gap-1">
      <label class="text-[10px] uppercase font-bold text-terminal-text/90 tracking-wider">Market</label>
      <select
        :value="form.market || ''"
        @change="updateField('market', ($event.target as HTMLSelectElement).value)"
        class="w-full appearance-none bg-terminal-black border border-terminal-gray/30 rounded px-2 py-1.5 text-xs text-terminal-text hover:border-terminal-gray/50 focus:border-terminal-accent focus:outline-none transition-colors cursor-pointer"
      >
        <option value="" disabled>Select Market</option>
        <option v-for="option in marketOptions" :key="option" :value="option">{{ option }}</option>
      </select>
    </div>

    <!-- Status -->
    <div class="flex flex-col gap-1">
      <label class="text-[10px] uppercase font-bold text-terminal-text/90 tracking-wider">Status</label>
      <select
        :value="form.status || ''"
        @change="updateField('status', ($event.target as HTMLSelectElement).value)"
        class="w-full appearance-none bg-terminal-black border border-terminal-gray/30 rounded px-2 py-1.5 text-xs text-terminal-text hover:border-terminal-gray/50 focus:border-terminal-accent focus:outline-none transition-colors cursor-pointer"
      >
        <option value="" disabled>Select Status</option>
        <option v-for="status in statusOptions" :key="status" :value="status">
          {{ status }}
        </option>
      </select>
    </div>

    <!-- Risk -->
    <div class="flex flex-col gap-1">
      <label class="text-[10px] uppercase font-bold text-terminal-text/90 tracking-wider">Risk</label>
      <input
        type="number"
        step="any"
        :value="form.risk ?? ''"
        @input="updateField('risk', ($event.target as HTMLInputElement).value === '' ? null : Number(($event.target as HTMLInputElement).value))"
        class="bg-terminal-black border border-terminal-gray/30 rounded px-2 py-1.5 text-sm text-terminal-highlight focus:border-terminal-accent focus:outline-none transition-colors"
        placeholder="0.00"
      />
    </div>

    <!-- PNL -->
    <div class="flex flex-col gap-1">
      <label class="text-[10px] uppercase font-bold text-terminal-text/90 tracking-wider">PNL</label>
      <input
        type="number"
        step="any"
        :value="form.pnl ?? ''"
        @input="updateField('pnl', ($event.target as HTMLInputElement).value === '' ? null : Number(($event.target as HTMLInputElement).value))"
        class="bg-terminal-black border border-terminal-gray/30 rounded px-2 py-1.5 text-sm font-mono focus:border-terminal-accent focus:outline-none transition-colors"
        :class="Number(form.pnl ?? 0) > 0 ? 'text-emerald-400' : Number(form.pnl ?? 0) < 0 ? 'text-rose-400' : 'text-terminal-text'"
        placeholder="0.00"
      />
    </div>

    <!-- RR -->
    <div class="flex flex-col gap-1">
      <label class="text-[10px] uppercase font-bold text-terminal-text/90 tracking-wider">RR</label>
      <input
        type="number"
        step="any"
        :value="form.rr ?? ''"
        @input="updateField('rr', ($event.target as HTMLInputElement).value === '' ? null : Number(($event.target as HTMLInputElement).value))"
        class="bg-terminal-black border border-terminal-gray/30 rounded px-2 py-1.5 text-sm text-terminal-highlight focus:border-terminal-accent focus:outline-none transition-colors font-mono"
        placeholder="0.00"
      />
    </div>
  </div>
</template>
