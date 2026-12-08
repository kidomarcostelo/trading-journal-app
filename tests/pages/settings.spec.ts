import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref, nextTick } from 'vue'
import SettingsPage from '../../pages/settings.vue'

// Mock dependencies
vi.mock('../../composables/useJournalConfiguration', () => ({
  useJournalConfiguration: vi.fn()
}))

vi.stubGlobal('navigateTo', vi.fn())
vi.stubGlobal('useColorMode', vi.fn(() => ({ value: 'dark' })))

vi.mock('../../composables/useToast', () => ({
  useToast: () => ({ addToast: vi.fn() })
}))

import { useJournalConfiguration } from '../../composables/useJournalConfiguration'

describe('Settings Page', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        const emptyConfig = {
            categories: [],
            panels: [],
            visibleTradeFormChips: ['Strategies', 'Setups'],
            strategyChecklists: {},
        }
        // @ts-ignore
        useJournalConfiguration.mockReturnValue({
            configuration: ref(emptyConfig),
            saveConfiguration: vi.fn().mockResolvedValue({ configuration: emptyConfig, persisted: true }),
            isLoading: ref(false),
            isSaving: ref(false),
            loadConfiguration: vi.fn().mockResolvedValue(emptyConfig),
        })
    })

    it('renders correctly', () => {
        const wrapper = mount(SettingsPage, {
          global: {
            stubs: {
              ToastNotification: true,
              NuxtLink: true,
              AppSidebar: true,
              SettingsChecklist: true
            }
          }
        })
        expect(wrapper.text()).toContain('System Settings')
    })

    it('can add a new panel', async () => {
        const wrapper = mount(SettingsPage, {
          global: {
            stubs: {
              ToastNotification: true,
              NuxtLink: true,
              AppSidebar: true,
              TransitionGroup: true,
              SettingsChecklist: true
            }
          }
        })
        
        // Wait for initial fetch
        await flushPromises()
        
        // Find the "Add New Panel" button by text
        const buttons = wrapper.findAll('button')
        const addBtn = buttons.find(b => b.text().includes('Add New Panel'))
        
        if (!addBtn) throw new Error('Add New Panel button not found')
        
        await addBtn.trigger('click')
        await flushPromises()
        
        // Should render a panel title input
        expect(wrapper.find('input[placeholder="Panel Title..."]').exists()).toBe(true)
    })

    it('renders Connected Journals section in Settings for switching and unlinking Journals', async () => {
        const fetchMock = vi.fn(async (url: string) => {
            if (url === '/api/session') {
                return {
                    mode: 'user',
                    user: { email: 'trader@gmail.com', isGuest: false },
                    activeSpreadsheetId: 'sheet-1',
                    canPersist: true,
                    canUploadMedia: true,
                    needsReauth: false,
                    needsJournalSetup: false,
                }
            }
            if (url === '/api/journals') {
                return {
                    mode: 'user',
                    activeJournalId: 'sheet-1',
                    journals: [
                        { id: 'sheet-1', title: 'Main Journal', lastOpenedAt: '2026-12-03T10:00:00.000Z' },
                        { id: 'sheet-2', title: 'Crypto Journal', lastOpenedAt: '2026-12-02T10:00:00.000Z' },
                    ],
                }
            }
            if (url === '/api/journals/sheet-2') {
                return {
                    mode: 'user',
                    activeJournalId: 'sheet-1',
                    journals: [
                        { id: 'sheet-1', title: 'Main Journal', lastOpenedAt: '2026-12-03T10:00:00.000Z' },
                    ],
                }
            }
            return {}
        })
        vi.stubGlobal('$fetch', fetchMock)

        const wrapper = mount(SettingsPage, {
            global: {
                stubs: {
                    ToastNotification: true,
                    NuxtLink: true,
                    AppSidebar: true,
                    SettingsChecklist: true,
                },
            },
        })
        await flushPromises()

        expect(wrapper.text()).toContain('Connected Journals')
        expect(wrapper.text()).toContain('Main Journal')
        expect(wrapper.text()).toContain('Crypto Journal')

        const unlinkBtn = wrapper.find('[data-testid="unlink-journal-sheet-2"]')
        expect(unlinkBtn.exists()).toBe(true)
        await unlinkBtn.trigger('click')
        await flushPromises()

        expect(fetchMock).toHaveBeenCalledWith('/api/journals/sheet-2', { method: 'DELETE' })
        expect(wrapper.text()).not.toContain('Crypto Journal')
    })
})