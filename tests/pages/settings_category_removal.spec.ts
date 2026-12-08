import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import SettingsPage from '../../pages/settings.vue'

// Mock dependencies
vi.mock('../../composables/useJournalConfiguration', () => ({
  useJournalConfiguration: vi.fn()
}))

vi.mock('../../composables/useToast', () => ({
  useToast: () => ({ addToast: vi.fn() })
}))

import { useJournalConfiguration } from '../../composables/useJournalConfiguration'

describe('Settings Page Category Removal', () => {
    let saveConfigurationMock: ReturnType<typeof vi.fn>

    beforeEach(() => {
        vi.clearAllMocks()
        const initialConfig = {
            categories: [
                { id: 'Cat1', values: ['Val1'] },
                { id: 'Strategies', values: ['Breakout', 'Pullback'] },
            ],
            panels: [
                { id: 'p1', title: 'Test Panel', categories: ['Cat1', 'Strategies'] }
            ],
            visibleTradeFormChips: ['Cat1', 'Strategies'],
            strategyChecklists: {
                Default: { rules: [{ description: 'Base', weight: 5, isMandatory: false }], tiers: [] },
                Breakout: { rules: [{ description: 'Vol', weight: 10, isMandatory: true }], tiers: [] },
            },
        }
        saveConfigurationMock = vi.fn().mockImplementation(async (cfg) => ({
            configuration: cfg,
            persisted: true,
        }))
        // @ts-ignore
        useJournalConfiguration.mockReturnValue({
            configuration: ref(initialConfig),
            saveConfiguration: saveConfigurationMock,
            isLoading: ref(false),
            isSaving: ref(false),
            loadConfiguration: vi.fn().mockResolvedValue(initialConfig),
        })
    })

    it('removes a category from a panel when the remove button is clicked', async () => {
        const wrapper = mount(SettingsPage, {
          global: {
            stubs: {
              NuxtLink: true,
              TransitionGroup: {
                template: '<div><slot /></div>'
              },
              X: true,
              GripVertical: true,
              Layers: true,
              ChevronDown: true,
              ChevronRight: true,
              Plus: true,
              Trash2: true,
              Library: true,
              ExternalLink: true,
              Save: true,
              ArrowLeft: true,
              SettingsIcon: true,
              SettingsChecklist: true
            }
          }
        })

        // Wait for onMounted and state sync
        await flushPromises()

        // Check if category 'Cat1' is in the panel
        expect(wrapper.find('[data-testid="category-item"]').exists()).toBe(true)
        expect(wrapper.find('[data-testid="category-item"]').text()).toContain('Cat1')

        // Find the remove button
        const removeBtn = wrapper.find('[data-testid="remove-category-btn"]')
        expect(removeBtn.exists()).toBe(true)
        
        await removeBtn.trigger('click')
        await flushPromises()

        // Category 'Cat1' is gone, 'Strategies' remains
        const remainingItems = wrapper.findAll('[data-testid="category-item"]')
        expect(remainingItems.map(item => item.text())).not.toContain('Cat1')
        expect(remainingItems.map(item => item.text())).toContain('Strategies')
    })

    it('cascades library tag category deletion across panels, visibleTradeFormChips, and strategyChecklists on save', async () => {
        const wrapper = mount(SettingsPage, {
          global: {
            stubs: {
              NuxtLink: true,
              TransitionGroup: {
                template: '<div><slot /></div>'
              },
              X: true,
              GripVertical: true,
              Layers: true,
              ChevronDown: true,
              ChevronRight: true,
              Plus: true,
              Trash2: true,
              Library: true,
              ExternalLink: true,
              Save: true,
              ArrowLeft: true,
              SettingsIcon: true,
              SettingsChecklist: true
            }
          }
        })

        await flushPromises()

        // Expand 'Strategies' in the library sidebar so its delete button is rendered
        const strategyRow = wrapper.findAll('span').find(el => el.text().trim() === 'Strategies')
        expect(strategyRow).toBeDefined()
        await strategyRow!.trigger('click')
        await flushPromises()

        const deleteBtn = wrapper.find('[data-testid="delete-library-category-Strategies"]')
        expect(deleteBtn.exists()).toBe(true)
        await deleteBtn.trigger('click')
        await flushPromises()

        await wrapper.find('[data-testid="save-configuration-btn"]').trigger('click')
        await flushPromises()

        expect(saveConfigurationMock).toHaveBeenCalledTimes(1)
        const savedPayload = saveConfigurationMock.mock.calls[0][0]
        expect(savedPayload.categories.map((c: { id: string }) => c.id)).toEqual(['Cat1'])
        expect(savedPayload.panels[0].categories).toEqual(['Cat1'])
        expect(savedPayload.visibleTradeFormChips).toEqual(['Cat1'])
        expect(savedPayload.strategyChecklists).not.toHaveProperty('Breakout')
        expect(savedPayload.strategyChecklists).toHaveProperty('Default')
    })
})
