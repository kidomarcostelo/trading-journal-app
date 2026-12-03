import { ref } from 'vue'
import { useSessionContext } from '~/composables/useSessionContext'
import { getHttpErrorMessage, getHttpErrorStatus } from '~/utils/httpErrors'

export const CLIENT_MAX_SCREENSHOT_BYTES = 10 * 1024 * 1024 // 10 MB

export const CLIENT_ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
])

export interface DriveUploadResult {
  fileId: string
  driveUrl: string
  proxyUrl: string
  mimeType: string
}

export function validateClientImageFile(file: File): string | null {
  const mime = (file.type || '').trim().toLowerCase()
  if (!CLIENT_ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
    return `"${file.name || 'file'}" is not a supported image (PNG, JPEG, WEBP, or GIF).`
  }
  if (file.size <= 0) {
    return `"${file.name || 'file'}" is empty.`
  }
  if (file.size > CLIENT_MAX_SCREENSHOT_BYTES) {
    return `"${file.name || 'file'}" exceeds the 10 MB upload limit.`
  }
  return null
}

export function extractClipboardImageFiles(clipboardData: DataTransfer | null | undefined): File[] {
  if (!clipboardData) return []
  const files: File[] = []

  if (clipboardData.items) {
    for (const item of Array.from(clipboardData.items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const extracted = item.getAsFile()
        if (extracted) files.push(extracted)
      }
    }
  }

  if (files.length === 0 && clipboardData.files) {
    for (const file of Array.from(clipboardData.files)) {
      if (file.type.startsWith('image/')) {
        files.push(file)
      }
    }
  }

  return files
}

/**
 * Shared client helper for uploading one or more screenshot Files to `/api/media/drive`
 * with upfront MIME/size validation, re-entrant upload guarding, and Demo/Guest capability gating.
 */
export function useScreenshotUpload() {
  const { canUploadMedia, markReauthRequired } = useSessionContext()
  const isUploading = ref(false)
  const uploadError = ref('')

  const uploadFiles = async (
    rawFiles: File[] | FileList | null | undefined,
    meta: { tradeId?: string; kind: 'before' | 'after' }
  ): Promise<string[]> => {
    if (isUploading.value) return []
    uploadError.value = ''

    const fileList = rawFiles ? Array.from(rawFiles) : []
    if (fileList.length === 0) return []

    if (!canUploadMedia.value) {
      uploadError.value = 'Drive upload is unavailable in Demo/Guest mode. Paste external image URLs instead.'
      return []
    }

    const uploadedUrls: string[] = []
    isUploading.value = true

    try {
      for (const file of fileList) {
        const validationError = validateClientImageFile(file)
        if (validationError) {
          uploadError.value = validationError
          continue
        }

        const body = new FormData()
        body.append('file', file)
        body.append('kind', meta.kind)
        if (meta.tradeId) {
          body.append('tradeId', meta.tradeId)
        }

        const res = await $fetch<DriveUploadResult>('/api/media/drive', {
          method: 'POST',
          body,
        })
        if (res?.driveUrl) {
          uploadedUrls.push(res.driveUrl)
        }
      }
    } catch (err: unknown) {
      if (getHttpErrorStatus(err) === 401) {
        markReauthRequired()
      }
      uploadError.value = getHttpErrorMessage(err, 'Failed to upload image to Google Drive.')
    } finally {
      isUploading.value = false
    }

    return uploadedUrls
  }

  return {
    canUploadMedia,
    isUploading,
    uploadError,
    uploadFiles,
    extractClipboardImageFiles,
  }
}
