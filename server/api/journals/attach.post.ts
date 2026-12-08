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
      forbiddenMessage: 'Cannot attach Journals in demo or guest mode.',
      fallbackErrorMessage: 'Failed to attach existing Journal',
    },
    (client, body) =>
      defaultSpreadsheetBootstrapper.attachExisting(client, extractSheetUrlOrIdInput(body))
  )
)
