import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { matchesGlob } from 'node:path';

import type { Browser, Page } from '@playwright/test';

import { expect, test } from '../../../support/test.js';
import { splitHosting, type HostingHeaderRule } from '../../support/split-hosting.js';

/**
 * What the browser keeps of the admin's own site (behaviour A160, lesson 707: a cached `admin.mjs` built the pipeline without its
 * release). The headers are the ones Hosting is told (`firebase.json` split by the site build), served by a loopback server to a
 * browser context with its HTTP cache: a route, as the e2e firewall installs one, would switch that cache off. The pages and
 * scripts are small stand-ins at the admin's addresses: the cache rules are under test, not the admin.
 */

/** Hosting's own default for a file no rule names a `Cache-Control` for. */
const HOSTING_DEFAULT = 'max-age=3600';

const PAGE = '/admin/';
const SCRIPT = '/admin/admin.mjs';
const RUNTIME = '/admin/runtime.json';
const BUNDLE = '/admin/install/1-0-0-e2e0001/server.tgz';
const BUNDLE_MANIFEST = '/admin/install/1-0-0-e2e0001/manifest.json';

function applies(rule: HostingHeaderRule, path: string): boolean {
    return rule.regex === undefined
        ? matchesGlob(path.slice(1), String(rule.source).replace(/^\//, ''))
        : new RegExp(rule.regex).test(path);
}

/** The `Cache-Control` Hosting answers `path` with: the last rule that names one. */
function cacheControl(path: string, rules: readonly HostingHeaderRule[]): string {
    const named = rules
        .filter((rule) => applies(rule, path))
        .flatMap(({ headers }) => headers.filter(({ key }) => key === 'Cache-Control').map(({ value }) => value));
    return named.at(-1) ?? HOSTING_DEFAULT;
}

interface Site {
    readonly origin: string;
    readonly server: Server;
    /** The release the site holds from now on, as after a deploy. */
    deploy(release: string): void;
}

/** The admin's site at a loopback address: a page whose script writes its release into the page's title. */
async function serveSite(rules: readonly HostingHeaderRule[]): Promise<Site> {
    let release = 'first';
    const bodies: Readonly<Record<string, () => readonly [string, string]>> = {
        [PAGE]: () => ['text/html', `<!doctype html><html lang="en"><title>none</title><script type="module" src="${SCRIPT}"></script>`],
        [SCRIPT]: () => ['text/javascript', `document.title = ${JSON.stringify(release)};`],
    };
    const server = createServer((request, response) => {
        const path = request.url ?? '';
        const body = bodies[path];
        if (body === undefined) {
            response.writeHead(404).end();
            return;
        }
        const [type, text] = body();
        response.writeHead(200, { 'content-type': type, 'cache-control': cacheControl(path, rules) }).end(text);
    });
    await new Promise<void>((ready) => {
        server.listen(0, '127.0.0.1', ready);
    });
    return {
        origin: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`,
        server,
        deploy: (next) => {
            release = next;
        },
    };
}

/** Opens the site, deploys the next release and reloads, in a browser context with its cache on: the release that then runs. */
async function afterReload(browser: Browser, site: Site): Promise<string> {
    const context = await browser.newContext();
    try {
        const page: Page = await context.newPage();
        await page.goto(`${site.origin}${PAGE}`);
        await expect(page).toHaveTitle('first');
        site.deploy('second');
        await page.reload();
        await expect(page).not.toHaveTitle('none');
        return await page.title();
    } finally {
        await context.close();
        site.server.close();
    }
}

test(
    "The admin's own site revalidates its pages, scripts and release file, and keeps its install bundles for a year",
    { tag: '@S-A160-HAPPY-ADMIN-NO-CACHE' },
    () => {
        const rules = splitHosting().admin.headers;

        const revalidated = [PAGE, '/admin/index.html', SCRIPT, RUNTIME, BUNDLE_MANIFEST];
        expect(revalidated.map((path) => [path, cacheControl(path, rules)])).toEqual(revalidated.map((path) => [path, 'no-cache']));
        expect(cacheControl(BUNDLE, rules)).toBe('public, max-age=31536000, immutable');
    },
);

test(
    "A reload after a deploy runs the new admin, which Hosting's own default would not",
    { tag: '@S-A160-BAD-ADMIN-STALE-SCRIPT' },
    async ({ browser }) => {
        expect(await afterReload(browser, await serveSite(splitHosting().admin.headers))).toBe('second');
        // The same site with no rule of its own: the script the browser kept for an hour runs again.
        expect(await afterReload(browser, await serveSite([]))).toBe('first');
    },
);
