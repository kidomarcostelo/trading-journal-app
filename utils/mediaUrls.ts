const DRIVE_FILE_PATH_REGEX = /(?:^|https?:\/\/)drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i
const DRIVE_ID_QUERY_REGEX = /^(?:https?:\/\/)?drive\.google\.com\/(?:open|uc|thumbnail)\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i
const PROXY_PATH_REGEX = /^\/api\/media\/drive\/([a-zA-Z0-9_-]+)(?:[?#].*)?$/i
const SAFE_DRIVE_ID_REGEX = /^[a-zA-Z0-9_-]+$/

/**
 * Extract a Google Drive file ID from a recognized Drive share/direct link or proxy path.
 * Returns null for external image URLs or unrecognized inputs.
 */
export function extractDriveFileId(rawUrl: string | undefined | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null

  const proxyMatch = trimmed.match(PROXY_PATH_REGEX)
  if (proxyMatch?.[1] && SAFE_DRIVE_ID_REGEX.test(proxyMatch[1])) {
    return proxyMatch[1]
  }

  try {
    const parsed = new URL(trimmed)
    if (parsed.hostname.toLowerCase() === 'drive.google.com') {
      const pathMatch = parsed.pathname.match(/^\/file\/d\/([a-zA-Z0-9_-]+)/)
      if (pathMatch?.[1] && SAFE_DRIVE_ID_REGEX.test(pathMatch[1])) {
        return pathMatch[1]
      }
      const idParam = parsed.searchParams.get('id')?.trim() || ''
      if (idParam && SAFE_DRIVE_ID_REGEX.test(idParam)) {
        return idParam
      }
    }
    return null
  } catch {
    const fileMatch = trimmed.match(DRIVE_FILE_PATH_REGEX)
    if (fileMatch?.[1] && SAFE_DRIVE_ID_REGEX.test(fileMatch[1])) {
      return fileMatch[1]
    }
    const queryMatch = trimmed.match(DRIVE_ID_QUERY_REGEX)
    if (queryMatch?.[1] && SAFE_DRIVE_ID_REGEX.test(queryMatch[1])) {
      return queryMatch[1]
    }
  }

  return null
}

export function toDriveViewUrl(fileId: string): string {
  return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`
}

export function toDriveProxyUrl(fileId: string): string {
  return `/api/media/drive/${encodeURIComponent(fileId)}`
}

/**
 * Validate that a URL uses an allowed web/app protocol (`http:`, `https:`, or relative `/path`)
 * and blocks active schemes like `javascript:` or `data:`.
 */
export function sanitizeSafeMediaUrl(rawUrl: string | undefined | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed
  }

  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString()
    }
  } catch {
    return null
  }

  return null
}

/**
 * Resolve stored image URLs for client <img> rendering: recognized Google Drive URLs
 * load via the authenticated `/api/media/drive/<id>` proxy; safe external URLs pass through unchanged.
 */
export function resolveMediaPreviewUrl(rawUrl: string | undefined | null): string {
  if (!rawUrl || typeof rawUrl !== 'string') return ''
  const trimmed = rawUrl.trim()
  if (!trimmed) return ''

  const driveId = extractDriveFileId(trimmed)
  if (driveId) return toDriveProxyUrl(driveId)

  return sanitizeSafeMediaUrl(trimmed) ?? ''
}
