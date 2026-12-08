<script setup lang="ts">
import { computed } from 'vue'
import { useAnalytics } from '~/composables/useAnalytics'
import type { Trade } from '~/types'
import { TrendingDown, RefreshCcw, ShieldCheck } from 'lucide-vue-next'

const props = withDefaults(defineProps<{
  trades: Trade[]
  initialBalance?: number
  riskPerTrade?: number
}>(), {
  initialBalance: 10000,
  riskPerTrade: 0.02,
})

const { calculateRiskOverview } = useAnalytics()

const overview = computed(() =>
  calculateRiskOverview(props.trades || [], props.initialBalance, props.riskPerTrade)
)

const riskOfRuin = computed(() => overview.value.riskOfRuin)
const mdd = computed(() => overview.value.maxDrawdown)
const consecutiveLosses = computed(() => overview.value.maxConsecutiveLosses)
</script>

<template>
  <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
    <!-- Risk of Ruin -->
    <div class="bg-terminal-black border border-terminal-gray/30 rounded-lg p-4 flex flex-col gap-2">
      <div class="flex items-center gap-2 text-terminal-text/60">
        <ShieldCheck class="w-4 h-4" />
        <span class="text-xs uppercase font-bold tracking-wider">Risk of Ruin</span>
      </div>
      <div class="text-2xl font-bold font-mono" :class="riskOfRuin > 0.1 ? 'text-rose-400' : 'text-emerald-400'">
        {{ (riskOfRuin * 100).toFixed(2) }}%
      </div>
      <p class="text-[10px] text-terminal-text/40 leading-tight">
        Probability of losing your entire account based on current edge.
      </p>
    </div>

    <!-- Max Drawdown -->
    <div class="bg-terminal-black border border-terminal-gray/30 rounded-lg p-4 flex flex-col gap-2">
      <div class="flex items-center gap-2 text-terminal-text/60">
        <TrendingDown class="w-4 h-4" />
        <span class="text-xs uppercase font-bold tracking-wider">Max Drawdown</span>
      </div>
      <div class="text-2xl font-bold font-mono text-rose-400">
        {{ mdd.toFixed(2) }}%
      </div>
      <p class="text-[10px] text-terminal-text/40 leading-tight">
        The largest peak-to-trough decline in your equity curve.
      </p>
    </div>

    <!-- Consecutive Losses -->
    <div class="bg-terminal-black border border-terminal-gray/30 rounded-lg p-4 flex flex-col gap-2">
      <div class="flex items-center gap-2 text-terminal-text/60">
        <RefreshCcw class="w-4 h-4" />
        <span class="text-xs uppercase font-bold tracking-wider">Consecutive Losses</span>
      </div>
      <div class="text-2xl font-bold font-mono text-terminal-highlight">
        {{ consecutiveLosses }}
      </div>
      <p class="text-[10px] text-terminal-text/40 leading-tight">
        Longest losing streak. Can you handle another {{ consecutiveLosses }}?
      </p>
    </div>
  </div>
</template>
