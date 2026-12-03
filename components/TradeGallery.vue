<script setup lang="ts">
import { Image as ImageIcon, ArrowRight } from 'lucide-vue-next'
import type { Trade } from '~/types'
import { getPnLClass } from '~/utils/tradeUpdates'
import { resolveMediaPreviewUrl } from '~/utils/mediaUrls'

defineProps<{
  trades: Partial<Trade>[]
}>()
</script>

<template>
  <div class="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
    <div
      v-for="trade in trades"
      :key="trade.id"
      class="bg-terminal-dark border border-terminal-gray rounded-xl overflow-hidden flex flex-col group hover:shadow-md transition-all shadow-sm"
    >
      <!-- Header Info -->
      <div class="p-4 flex items-center justify-between border-b border-terminal-gray/50 bg-terminal-black/20">
        <div>
          <h3 class="font-semibold text-terminal-highlight text-base">{{ trade.pair || 'Unknown' }}</h3>
          <p class="text-xs text-terminal-text/50 font-mono mt-0.5">{{ trade.date || trade.createdAt || 'No Date' }}</p>
        </div>
        <div :class="['px-2.5 py-1 rounded-md border text-xs font-medium font-mono', getPnLClass(trade)]">
          {{ trade.pnl ?? '0' }}
        </div>
      </div>

      <!-- Image Comparison -->
      <div class="flex-1 flex bg-terminal-black/50 relative aspect-video">
        <!-- Before -->
        <div class="flex-1 relative border-r border-terminal-gray/50 group/before">
          <img
            v-if="trade.beforePictures?.length"
            :src="resolveMediaPreviewUrl(trade.beforePictures[0])"
            class="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity"
            alt="Before"
          />
          <div v-else class="w-full h-full flex flex-col items-center justify-center text-terminal-text/20">
            <ImageIcon class="w-6 h-6 mb-2 opacity-50" />
            <span class="text-[10px] uppercase font-medium">Before</span>
          </div>
          <div class="absolute top-3 left-3 px-2 py-1 bg-black/60 backdrop-blur-sm text-[10px] text-white rounded-md border border-white/10 font-medium shadow-sm">
            Plan
          </div>
        </div>

        <!-- After -->
        <div class="flex-1 relative group/after">
          <img
            v-if="trade.afterPictures?.length"
            :src="resolveMediaPreviewUrl(trade.afterPictures[0])"
            class="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity"
            alt="After"
          />
          <div v-else class="w-full h-full flex flex-col items-center justify-center text-terminal-text/20">
            <ImageIcon class="w-6 h-6 mb-2 opacity-50" />
            <span class="text-[10px] uppercase font-medium">After</span>
          </div>
          <div class="absolute top-3 right-3 px-2 py-1 bg-black/60 backdrop-blur-sm text-[10px] text-white rounded-md border border-white/10 font-medium shadow-sm">
            Result
          </div>
        </div>

        <!-- Separator Icon -->
        <div class="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div class="bg-terminal-dark border border-terminal-gray rounded-full p-1.5 shadow-xl">
            <ArrowRight class="w-3.5 h-3.5 text-terminal-text/70" />
          </div>
        </div>
      </div>

      <!-- Footer / Tags -->
      <div class="p-4 bg-terminal-dark flex flex-col gap-3">
        <div class="flex flex-wrap gap-1.5">
          <template v-for="(values, category) in trade.tags || {}" :key="category">
            <span
              v-for="tag in values"
              :key="`${category}-${tag}`"
              class="px-2 py-0.5 bg-terminal-accent/10 text-terminal-accent text-[10px] rounded-md border border-terminal-accent/20 font-medium"
            >
              {{ tag }}
            </span>
          </template>
        </div>
        <div v-if="trade.duringJournal" class="text-xs text-terminal-text/60 italic line-clamp-2 leading-relaxed">
          {{ trade.duringJournal }}
        </div>
      </div>
    </div>

    <div v-if="trades.length === 0" class="col-span-full py-24 text-center text-terminal-text/30 border border-dashed border-terminal-gray rounded-xl">
      <p class="text-sm">Gallery is empty.</p>
    </div>
  </div>
</template>
