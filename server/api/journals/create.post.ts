import { defineEventHandler } from 'h3'
import {
  type JournalProvisioningResponse,
  runJournalProvisioning,
} from '../../bootstrap/journalProvisioning'
import { defaultSpreadsheetBootstrapper } from '../../bootstrap/spreadsheetBootstrapper'

export default defineEventHandler((event): Promise<JournalProvisioningResponse> =>
  runJournalProvisioning(
    event,
    {
      forbiddenMessage: 'Cannot create Journals in demo or guest mode.',
      fallbackErrorMessage: 'Failed to create new Journal spreadsheet',
    },
    (client, body) => {
      const title = typeof body?.title === 'string' ? body.title : ''
      return defaultSpreadsheetBootstrapper.createJournal(client, title)
    }
  )
)
