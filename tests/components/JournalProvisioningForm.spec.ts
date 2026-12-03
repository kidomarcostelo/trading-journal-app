import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import JournalProvisioningForm from '../../components/JournalProvisioningForm.vue'

const stateStore = new Map<string, any>()
vi.stubGlobal('useState', <T>(key: string, init: () => T) => {
  if (!stateStore.has(key)) {
    stateStore.set(key, ref(init()))
  }
  return stateStore.get(key)
})

vi.stubGlobal('useUserSession', () => ({
  user: ref({ email: 'trader@gmail.com', isGuest: false }),
}))

const fetchMock = vi.fn()
vi.stubGlobal('$fetch', fetchMock)

describe('JournalProvisioningForm', () => {
  beforeEach(() => {
    stateStore.clear()
    vi.clearAllMocks()
    fetchMock.mockResolvedValue({
      mode: 'user',
      activeJournalId: 'sheet-new',
      journals: [{ id: 'sheet-new', title: 'My Journal', lastOpenedAt: '2026-12-03T12:00:00.000Z' }],
    })
  })

  it('submits Create New Journal and emits completed', async () => {
    const { useSessionContext } = await import('../../composables/useSessionContext')
    const ctx = useSessionContext()
    ctx.sessionContext.value = {
      mode: 'user',
      user: { email: 'trader@gmail.com', isGuest: false },
      activeSpreadsheetId: null,
      canPersist: true,
      canUploadMedia: true,
      needsReauth: false,
      needsJournalSetup: true,
    }

    const wrapper = mount(JournalProvisioningForm)
    await wrapper.find('[data-testid="journal-title-input"]').setValue('Futures 2026')
    await wrapper.find('[data-testid="journal-submit-btn"]').trigger('click')
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith('/api/journals/create', {
      method: 'POST',
      body: { title: 'Futures 2026' },
    })
    expect(wrapper.emitted('completed')).toBeTruthy()
  })

  it('handles Initialize Sheet Link 409 conflict confirmation and retries with forceOverwrite: true', async () => {
    const { useSessionContext } = await import('../../composables/useSessionContext')
    const ctx = useSessionContext()
    ctx.sessionContext.value = {
      mode: 'user',
      user: { email: 'trader@gmail.com', isGuest: false },
      activeSpreadsheetId: null,
      canPersist: true,
      canUploadMedia: true,
      needsReauth: false,
      needsJournalSetup: true,
    }

    fetchMock
      .mockRejectedValueOnce(
        Object.assign(new Error('Conflict'), {
          statusCode: 409,
          statusMessage: 'Spreadsheet Master tab already contains trade rows.',
        })
      )
      .mockResolvedValueOnce({
        mode: 'user',
        activeJournalId: 'sheet-pop-1',
        journals: [{ id: 'sheet-pop-1', title: 'Reset Journal', lastOpenedAt: '2026-12-03T12:00:00.000Z' }],
      })

    const wrapper = mount(JournalProvisioningForm, {
      props: { initialMode: 'initialize' },
    })
    await wrapper.find('[data-testid="journal-link-input"]').setValue('sheet-pop-1')
    await wrapper.find('[data-testid="journal-submit-btn"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="overwrite-confirm-box"]').exists()).toBe(true)

    await wrapper.find('[data-testid="confirm-overwrite-btn"]').trigger('click')
    await flushPromises()

    expect(fetchMock).toHaveBeenLastCalledWith('/api/journals/initialize', {
      method: 'POST',
      body: { sheetUrlOrId: 'sheet-pop-1', forceOverwrite: true },
    })
    expect(wrapper.emitted('completed')).toBeTruthy()
  })

  it('submits Attach Existing Link cleanly', async () => {
    const { useSessionContext } = await import('../../composables/useSessionContext')
    const ctx = useSessionContext()
    ctx.sessionContext.value = {
      mode: 'user',
      user: { email: 'trader@gmail.com', isGuest: false },
      activeSpreadsheetId: null,
      canPersist: true,
      canUploadMedia: true,
      needsReauth: false,
      needsJournalSetup: true,
    }

    const wrapper = mount(JournalProvisioningForm, {
      props: { initialMode: 'attach' },
    })
    await wrapper
      .find('[data-testid="journal-link-input"]')
      .setValue('https://docs.google.com/spreadsheets/d/existing-1/edit')
    await wrapper.find('[data-testid="journal-submit-btn"]').trigger('click')
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith('/api/journals/attach', {
      method: 'POST',
      body: { sheetUrlOrId: 'https://docs.google.com/spreadsheets/d/existing-1/edit' },
    })
  })
})
