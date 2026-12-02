import { catalogueTranslator } from '../catalogue.js';
import { en } from './en.js';
import { ro, type AdminArchiveReplaceKey } from './ro.js';

export type { AdminArchiveReplaceKey } from './ro.js';

/** Replace layers from files on a computer (`docs/research/M20-import-local.md` §23), fetched with `<hcm-local-replace>` only. */
export const translateAdminArchiveReplace = catalogueTranslator<AdminArchiveReplaceKey>({ ro, en });
