import { defineEventHandler, getRouterParam, setResponseHeader } from 'h3'
import { DriveMediaStore, rethrowMediaError } from '../../../media/driveMediaStore'
import { ForbiddenSessionError, resolveSessionContext } from '../../../session/sessionContext'

export default defineEventHandler(async (event): Promise<Buffer> => {
  try {
    const ctx = await resolveSessionContext(event)
    if (ctx.mode !== 'user') {
      throw new ForbiddenSessionError('Private Drive media proxy is unavailable in demo or guest mode.')
    }
    if (!ctx.getGoogleDriveClient) {
      throw new ForbiddenSessionError('Google Drive client is unavailable for this session.')
    }

    const fileId = getRouterParam(event, 'fileId') || ''
    const driveClient = await ctx.getGoogleDriveClient()
    const streamed = await new DriveMediaStore(driveClient).streamFile(fileId)

    setResponseHeader(event, 'Content-Type', streamed.mimeType)
    setResponseHeader(event, 'Cache-Control', 'private, max-age=3600')
    setResponseHeader(event, 'X-Content-Type-Options', 'nosniff')
    setResponseHeader(event, 'Content-Security-Policy', "default-src 'none'; sandbox")
    if (!streamed.isInlineSafe) {
      setResponseHeader(event, 'Content-Disposition', 'attachment; filename="download"')
    }

    return streamed.buffer
  } catch (error: unknown) {
    rethrowMediaError(error, 'Failed to stream Google Drive media')
  }
})
