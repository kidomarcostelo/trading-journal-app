import { defineEventHandler } from 'h3'
import {
  extractSheetUrlOrIdInput,
  type JournalProvisioningResponse,
  runJournalProvisioning,
} from '../../bootstrap/journalProvisioning'
import { defaultSpreadsheetBootstrapper } from '../../bootstrap/spreadsheetBootstrapper'

export default defineEventHandler((event): Promise<JournalProvisioningResponse> =>
  runJournalProvisioning(
    event,
    {
      forbiddenMessage: 'Cannot initialize Journals in demo or guest mode.',
      fallbackErrorMessage: 'Failed to initialize Journal spreadsheet',
    },
    (client, body) =>
      defaultSpreadsheetBootstrapper.initializeSchema(client, extractSheetUrlOrIdInput(body), {
        forceOverwrite: Boolean(body?.forceOverwrite),
      })
  )
)
