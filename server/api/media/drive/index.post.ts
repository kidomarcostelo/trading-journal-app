import { defineEventHandler, readMultipartFormData } from 'h3'
import {
  DriveMediaStore,
  InvalidMediaUploadError,
  rethrowMediaError,
  type UploadedDriveScreenshot,
} from '../../../media/driveMediaStore'
import { ForbiddenSessionError, resolveSessionContext } from '../../../session/sessionContext'

export default defineEventHandler(async (event): Promise<UploadedDriveScreenshot> => {
  try {
    const ctx = await resolveSessionContext(event)
    if (ctx.mode !== 'user') {
      throw new ForbiddenSessionError('Screenshot uploads are disabled in demo or guest mode.')
    }
    if (!ctx.getGoogleDriveClient) {
      throw new ForbiddenSessionError('Google Drive client is unavailable for this session.')
    }

    const parts = await readMultipartFormData(event)
    if (!parts || parts.length === 0) {
      throw new InvalidMediaUploadError('Multipart form data with an image file is required.')
    }

    const filePart = parts.find(part => part.filename || part.name === 'file')
    if (!filePart || !filePart.data) {
      throw new InvalidMediaUploadError('An image file field is required.')
    }

    const tradeIdPart = parts.find(part => part.name === 'tradeId')
    const kindPart = parts.find(part => part.name === 'kind')
    const tradeId = tradeIdPart?.data ? tradeIdPart.data.toString('utf8').trim() : undefined
    const rawKind = kindPart?.data ? kindPart.data.toString('utf8').trim() : undefined
    const kind = rawKind === 'after' ? 'after' : rawKind === 'before' ? 'before' : undefined

    const driveClient = await ctx.getGoogleDriveClient()
    const store = new DriveMediaStore(driveClient)

    return await store.uploadScreenshot(
      {
        buffer: Buffer.isBuffer(filePart.data) ? filePart.data : Buffer.from(filePart.data),
        mimeType: filePart.type || '',
        filename: filePart.filename,
      },
      { tradeId, kind }
    )
  } catch (error: unknown) {
    rethrowMediaError(error, 'Failed to upload screenshot to Google Drive')
  }
})
