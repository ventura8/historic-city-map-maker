import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { splitAdminSite } from '../../../scripts/site/src/hosting/admin-site.js';

/**
 * The repository's own `firebase.json` as the site build splits it into the public map's site and the admin's
 * (DECISIONS-for-review.md §210; `scripts/site/src/hosting/admin-site.ts`), made from a tree in a folder: what Hosting is told.
 */

export interface HostingHeaderRule {
    readonly source?: string;
    readonly regex?: string;
    readonly headers: readonly { readonly key: string; readonly value: string }[];
}

interface HostingEntry {
    readonly redirects: readonly Readonly<Record<string, string>>[];
    readonly headers: readonly HostingHeaderRule[];
}

/** The public map's entry and the admin's own. */
export function splitHosting(): { readonly map: HostingEntry; readonly admin: HostingEntry } {
    const dir = mkdtempSync(join(tmpdir(), 'hcm-e2e-admin-site-'));
    const config = join(dir, 'firebase.json');
    try {
        mkdirSync(join(dir, 'public/admin'), { recursive: true });
        writeFileSync(join(dir, 'public/admin/index.html'), 'the admin');
        const { hosting } = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../firebase.json'), 'utf8')) as {
            hosting: Record<string, unknown>;
        };
        writeFileSync(config, JSON.stringify({ hosting: { ...hosting, site: 'demo-hcm', public: 'public' } }));
        splitAdminSite({ config, siteId: 'demo-hcm-admin' });
        const [map, admin] = (JSON.parse(readFileSync(config, 'utf8')) as { hosting: [HostingEntry, HostingEntry] }).hosting;
        return { map, admin };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
