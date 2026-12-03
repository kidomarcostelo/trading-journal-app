import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref, Suspense } from 'vue'
import TradeForm from '../../components/TradeForm.vue'
import TradeScreenshots from '../../components/TradeScreenshots.vue'
import PairGallery from '../../components/PairGallery.vue'
import TradeGallery from '../../components/TradeGallery.vue'
import TradeCarouselModal from '../../components/TradeCarouselModal.vue'
import type { Trade } from '../../types'

const stateStore = new Map<string, ReturnType<typeof ref>>()
vi.stubGlobal('useState', <T>(key: string, init: () => T) => {
  if (!stateStore.has(key)) {
    stateStore.set(key, ref(init()))
  }
  return stateStore.get(key)
})

vi.stubGlobal('useUserSession', () => ({
  user: ref({ email: 'trader@gmail.com', isGuest: false }),
}))

const useFetchMock = vi.fn().mockReturnValue({
  data: ref({ id: '99' }),
  error: ref(null),
})
vi.stubGlobal('useFetch', useFetchMock)

const fetchMock = vi.fn()
vi.stubGlobal('$fetch', fetchMock)

function mountSuspense(component: object, props: Record<string, unknown> = {}) {
  return mount(
    defineComponent({
      render() {
        return h(Suspense, null, {
          default: h(component, props),
          fallback: h('div', 'Loading...'),
        })
      },
    })
  )
}

async function seedSessionMode(canUploadMedia: boolean) {
  const { useSessionContext } = await import('../../composables/useSessionContext')
  const ctx = useSessionContext()
  ctx.sessionContext.value = {
    mode: canUploadMedia ? 'user' : 'guest',
    user: { email: canUploadMedia ? 'trader@gmail.com' : 'guest@portfolio.demo', isGuest: !canUploadMedia },
    activeSpreadsheetId: 'sheet-1',
    canPersist: canUploadMedia,
    canUploadMedia,
    needsReauth: false,
    needsJournalSetup: false,
  }
}

const sampleTrade: Partial<Trade> = {
  id: 'trade-1',
  pair: 'BTC/USD',
  direction: 'Long',
  beforePictures: [
    'https://drive.google.com/file/d/driveBefore1/view',
    'https://cdn.example.com/external-before.png',
  ],
  afterPictures: ['https://drive.google.com/open?id=driveAfter2'],
}

describe('Trade media components (proxy resolution & Drive uploads)', () => {
  beforeEach(() => {
    stateStore.clear()
    vi.clearAllMocks()
    fetchMock.mockResolvedValue({
      fileId: 'uploaded-999',
      driveUrl: 'https://drive.google.com/file/d/uploaded-999/view',
      proxyUrl: '/api/media/drive/uploaded-999',
      mimeType: 'image/png',
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('resolves Google Drive URLs to proxy URLs in PairGallery, TradeGallery, and TradeCarouselModal', () => {
    const pairWrapper = mount(PairGallery, {
      props: { trades: [sampleTrade] },
    })
    const pairImgs = pairWrapper.findAll('img')
    expect(pairImgs[0].attributes('src')).toBe('/api/media/drive/driveBefore1')
    expect(pairImgs[1].attributes('src')).toBe('/api/media/drive/driveAfter2')

    const galleryWrapper = mount(TradeGallery, {
      props: { trades: [sampleTrade] },
    })
    const galleryImgs = galleryWrapper.findAll('img')
    expect(galleryImgs[0].attributes('src')).toBe('/api/media/drive/driveBefore1')
    expect(galleryImgs[1].attributes('src')).toBe('/api/media/drive/driveAfter2')

    const modalWrapper = mount(TradeCarouselModal, {
      props: { trades: [sampleTrade], initialIndex: 0, isOpen: true },
      global: { stubs: { Teleport: true } },
    })
    expect(modalWrapper.find('img').attributes('src')).toBe('/api/media/drive/driveBefore1')
  })

  it('handles TradeScreenshots proxy rendering, single-fire nested input Ctrl+V paste, DnD, Open Original safety, and guest hiding', async () => {
    await seedSessionMode(true)
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)

    const wrapper = mount(TradeScreenshots, {
      props: { trade: sampleTrade },
    })
    const beforeImg = wrapper.find('img[alt="Before Setup"]')
    expect(beforeImg.attributes('src')).toBe('/api/media/drive/driveBefore1')

    await wrapper.find('button[title="Open Original"]').trigger('click')
    expect(openSpy).toHaveBeenCalledWith(
      'https://drive.google.com/file/d/driveBefore1/view',
      '_blank',
      'noopener,noreferrer'
    )

    // Pasting an image inside nested Before URL input must upload only ONCE (no parent dropzone double-fire)
    const clipBeforeFile = new File([new Uint8Array([1, 2, 3])], 'image.png', { type: 'image/png' })
    await wrapper.find('[data-testid="before-url-input"]').trigger('paste', {
      clipboardData: {
        items: [{ kind: 'file', type: 'image/png', getAsFile: () => clipBeforeFile }],
        files: [clipBeforeFile],
      },
    })
    await flushPromises()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted('update')?.[0]?.[0]).toEqual({
      beforePictures: [
        'https://drive.google.com/file/d/driveBefore1/view',
        'https://cdn.example.com/external-before.png',
        'https://drive.google.com/file/d/uploaded-999/view',
      ],
    })

    // Drag and drop on After section uploads & emits updated afterPictures
    fetchMock.mockResolvedValueOnce({
      fileId: 'dropped-after-1',
      driveUrl: 'https://drive.google.com/file/d/dropped-after-1/view',
      proxyUrl: '/api/media/drive/dropped-after-1',
      mimeType: 'image/png',
    })
    const afterFile = new File([new Uint8Array([4, 5, 6])], 'after.png', { type: 'image/png' })
    await wrapper.find('[data-testid="after-dropzone"]').trigger('drop', {
      dataTransfer: { files: [afterFile] },
    })
    await flushPromises()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(wrapper.emitted('update')?.[1]?.[0]).toEqual({
      afterPictures: [
        'https://drive.google.com/open?id=driveAfter2',
        'https://drive.google.com/file/d/dropped-after-1/view',
      ],
    })

    // Guest mode hides upload buttons while keeping URL paste active
    await seedSessionMode(false)
    await nextTick()
    expect(wrapper.find('[data-testid="before-upload-btn"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="after-upload-btn"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="before-url-input"]').exists()).toBe(true)
  })

  it('supports multi-image beforePictures, Drive upload, DnD, Ctrl+V, submission payload, and guest-mode upload hiding in TradeForm', async () => {
    await seedSessionMode(true)
    const wrapper = mountSuspense(TradeForm)
    await flushPromises()

    expect(wrapper.find('[data-testid="tradeform-upload-btn"]').exists()).toBe(true)

    const fileInput = wrapper.find('[data-testid="tradeform-file-input"]')
    const png = new File([new Uint8Array([7, 8, 9])], 'chart.png', { type: 'image/png' })
    Object.defineProperty(fileInput.element, 'files', { value: [png], configurable: true })
    await fileInput.trigger('change')
    await flushPromises()

    expect(wrapper.find('img[alt="Preview"]').attributes('src')).toBe('/api/media/drive/uploaded-999')

    await wrapper.find('[data-testid="tradeform-url-input"]').setValue('https://cdn.example.com/ext.png')
    await wrapper.find('[data-testid="tradeform-add-url-btn"]').trigger('click')
    await nextTick()

    expect(wrapper.find('img[alt="Preview"]').attributes('src')).toBe('https://cdn.example.com/ext.png')
    expect(wrapper.findAll('img[alt="Thumbnail"]').map(img => img.attributes('src'))).toEqual([
      '/api/media/drive/uploaded-999',
      'https://cdn.example.com/ext.png',
    ])

    await wrapper.find('[data-testid="tradeform-remove-preview"]').trigger('click')
    await nextTick()

    fetchMock.mockResolvedValueOnce({
      fileId: 'pasted-form-2',
      driveUrl: 'https://drive.google.com/file/d/pasted-form-2/view',
      proxyUrl: '/api/media/drive/pasted-form-2',
      mimeType: 'image/png',
    })
    const clipFile = new File([new Uint8Array([1, 2, 3])], 'clip.png', { type: 'image/png' })
    await wrapper.find('[data-testid="tradeform-dropzone"]').trigger('paste', {
      clipboardData: {
        items: [{ kind: 'file', type: 'image/png', getAsFile: () => clipFile }],
        files: [clipFile],
      },
    })
    await flushPromises()

    // Submit form with multiple beforePictures
    await wrapper.find('input[name="Pair"]').setValue('ETH/USD')
    await wrapper.find('form').trigger('submit.prevent')
    await flushPromises()

    const submitCall = useFetchMock.mock.calls.find(c => c[0] === '/api/trades')
    expect((submitCall?.[1] as { body: { beforePictures: string[] } }).body.beforePictures).toEqual([
      'https://drive.google.com/file/d/uploaded-999/view',
      'https://drive.google.com/file/d/pasted-form-2/view',
    ])

    // Guest mode hides Drive upload controls while keeping URL paste input active
    await seedSessionMode(false)
    await nextTick()
    expect(wrapper.find('[data-testid="tradeform-upload-btn"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="tradeform-url-input"]').exists()).toBe(true)
  })
})
