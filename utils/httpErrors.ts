/**
 * Extract HTTP status codes across $fetch (ofetch), H3 errors, and Google API errors.
 */
export function getHttpErrorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined
  const record = error as {
    statusCode?: unknown
    status?: unknown
    code?: unknown
    data?: { statusCode?: unknown; status?: unknown }
    response?: { status?: unknown }
  }
  if (typeof record.statusCode === 'number') return record.statusCode
  if (typeof record.status === 'number') return record.status
  if (typeof record.code === 'number') return record.code
  if (record.data && typeof record.data.statusCode === 'number') return record.data.statusCode
  if (record.data && typeof record.data.status === 'number') return record.data.status
  if (record.response && typeof record.response.status === 'number') return record.response.status
  return undefined
}

/**
 * Extract human-readable error messages across $fetch (ofetch), H3, and Error objects.
 */
export function getHttpErrorMessage(error: unknown, fallback = 'Request failed.'): string {
  if (!error || typeof error !== 'object') return fallback
  const record = error as {
    data?: { statusMessage?: unknown; message?: unknown }
    statusMessage?: unknown
    message?: unknown
  }
  const candidate =
    record.data?.statusMessage ??
    record.data?.message ??
    record.statusMessage ??
    record.message
  return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : fallback
}
