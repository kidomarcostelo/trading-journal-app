<script setup lang="ts">
import JournalProvisioningForm from '~/components/JournalProvisioningForm.vue'
import { useSessionContext } from '~/composables/useSessionContext'

const { isConnectModalOpen, connectModalTab, closeConnectModal } = useSessionContext()
</script>

<template>
  <div
    v-if="isConnectModalOpen"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
    @click.self="closeConnectModal"
  >
    <div class="w-full max-w-lg rounded-2xl bg-terminal-dark border border-terminal-gray shadow-2xl p-6 space-y-4">
      <div class="flex items-center justify-between border-b border-terminal-gray/40 pb-3">
        <div>
          <h3 class="text-sm font-bold uppercase tracking-wider text-terminal-highlight">
            Connect or Create a Journal
          </h3>
          <p class="text-[11px] text-terminal-text/50 mt-0.5">
            Create a new Google Sheet, initialize a blank link, or attach an existing Journal.
          </p>
        </div>
        <button
          type="button"
          data-testid="close-connect-modal"
          @click="closeConnectModal"
          class="p-1.5 rounded-lg text-terminal-text/50 hover:text-terminal-highlight hover:bg-terminal-gray/20 transition-colors"
          aria-label="Close"
        >
          <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>

      <JournalProvisioningForm :initial-mode="connectModalTab" @completed="closeConnectModal" />
    </div>
  </div>
</template>
