import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import AppSidebar from '../../components/AppSidebar.vue'
import { useSessionContext } from '../../composables/useSessionContext'

// Mock dependencies
import { h, ref } from 'vue'

vi.mock('lucide-vue-next', () => ({
  LogOut: { name: 'LogOut', render: () => h('div', { class: 'logout-icon' }) }
}))

// Mock useUI
const activeTabMock = ref('daily-trades')
const sidebarWidthMock = ref(240)
const isSidebarCollapsedMock = ref(false)
const toggleSidebarMock = vi.fn()

vi.mock('~/composables/useUI', () => ({
  useUI: vi.fn(() => ({
    activeTab: activeTabMock,
    sidebarWidth: sidebarWidthMock,
    isSidebarCollapsed: isSidebarCollapsedMock,
    toggleSidebar: toggleSidebarMock
  }))
}))

// Mock useUserSession
const clearMock = vi.fn()
vi.mock('#auth', () => ({})) // prevent Nuxt auth import issues if any
vi.stubGlobal('useUserSession', vi.fn().mockReturnValue({
  user: ref({ email: 'test@example.com' }),
  clear: clearMock
}))

// Mock router
const pushMock = vi.fn()
vi.stubGlobal('navigateTo', pushMock)
vi.stubGlobal('useRoute', vi.fn(() => ({ path: '/dashboard' })))

describe('AppSidebar', () => {
  it('renders correctly', () => {
    const wrapper = mount(AppSidebar, {
      global: {
        stubs: {
          PaneNav: {
            template: `
              <div class="pane-nav-stub">
                <button @click="$emit('update:activeTab', 'settings')">Settings</button>
                <button @click="$emit('update:activeTab', 'daily-trades')">Dashboard</button>
              </div>
            `,
            props: ['activeTab', 'collapsed']
          }
        }
      }
    })
    expect(wrapper.exists()).toBe(true)
  })

  it('navigates to settings when settings tab is selected', async () => {
    const wrapper = mount(AppSidebar, {
      global: {
        stubs: {
          PaneNav: {
            template: `<button class="settings-btn" @click="$emit('update:activeTab', 'settings')">Settings</button>`,
            props: ['activeTab', 'collapsed']
          }
        }
      }
    })

    await wrapper.find('.settings-btn').trigger('click')
    
    expect(activeTabMock.value).toBe('settings')
    expect(pushMock).toHaveBeenCalledWith('/settings')
  })

  it('navigates to dashboard when other tab is selected', async () => {
    const wrapper = mount(AppSidebar, {
      global: {
        stubs: {
          PaneNav: {
            template: `<button class="dashboard-btn" @click="$emit('update:activeTab', 'daily-trades')">Dashboard</button>`,
            props: ['activeTab', 'collapsed']
          }
        }
      }
    })

    await wrapper.find('.dashboard-btn').trigger('click')
    
    expect(activeTabMock.value).toBe('daily-trades')
    expect(pushMock).toHaveBeenCalledWith('/dashboard')
  })

  it('logs out user', async () => {
    const wrapper = mount(AppSidebar, {
      global: {
        stubs: {
          PaneNav: true
        }
      }
    })

    // Find logout button by icon class or text
    const logoutBtn = wrapper.findAll('button').find(b => 
      b.text().includes('test') || 
      b.find('.logout-icon').exists()
    )
    
    if (logoutBtn) {
        await logoutBtn.trigger('click')
        expect(clearMock).toHaveBeenCalled()
        expect(pushMock).toHaveBeenCalledWith('/login')
    } else {
        throw new Error('Logout button not found')
    }
  })

  it('renders Journal Switcher for user sessions and triggers switchJournal on selection', async () => {
    const { sessionContext, journals, activeJournalId, mode, loadSessionContext } = useSessionContext()
    const fetchSpy = vi.fn().mockImplementation(async (url: string) => {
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
            { id: 'sheet-2', title: 'Swing Challenge', lastOpenedAt: '2026-12-02T10:00:00.000Z' },
          ],
        }
      }
      if (url === '/api/journals/switch') {
        return {
          mode: 'user',
          activeJournalId: 'sheet-2',
          journals: [
            { id: 'sheet-2', title: 'Swing Challenge', lastOpenedAt: '2026-12-03T11:00:00.000Z' },
            { id: 'sheet-1', title: 'Main Journal', lastOpenedAt: '2026-12-03T10:00:00.000Z' },
          ],
        }
      }
      return {}
    })
    vi.stubGlobal('$fetch', fetchSpy)

    const wrapper = mount(AppSidebar, {
      global: { stubs: { PaneNav: true, NuxtLink: true } },
    })
    await loadSessionContext(true)
    await flushPromises()

    expect(mode.value).toBe('user')
    expect(sessionContext.value?.activeSpreadsheetId).toBe('sheet-1')
    expect(journals.value).toHaveLength(2)

    const switcher = wrapper.find('[data-testid="journal-switcher"]')
    expect(switcher.exists()).toBe(true)
    await switcher.setValue('sheet-2')
    await flushPromises()

    expect(fetchSpy).toHaveBeenCalledWith('/api/journals/switch', {
      method: 'POST',
      body: { journalId: 'sheet-2' },
    })
    expect(activeJournalId.value).toBe('sheet-2')

    // Reset select value if before-switch guard aborts switching
    const abortUnreg = useSessionContext().registerBeforeJournalSwitch(() => false)
    await switcher.setValue('sheet-1')
    await flushPromises()
    expect((switcher.element as HTMLSelectElement).value).toBe('sheet-2')
    abortUnreg()

    // + Connect opens Connect/Create modal
    await wrapper.find('[data-testid="sidebar-connect-journal"]').trigger('click')
    expect(useSessionContext().isConnectModalOpen.value).toBe(true)
    useSessionContext().closeConnectModal()

    // When needsJournalSetup is true, sidebar shows setup trigger button
    sessionContext.value = {
      ...sessionContext.value!,
      activeSpreadsheetId: null,
      needsJournalSetup: true,
    }
    journals.value = []
    activeJournalId.value = null
    await flushPromises()

    const setupBtn = wrapper.find('[data-testid="sidebar-setup-journal"]')
    expect(setupBtn.exists()).toBe(true)
    await setupBtn.trigger('click')
    expect(useSessionContext().isConnectModalOpen.value).toBe(true)
  })
})
