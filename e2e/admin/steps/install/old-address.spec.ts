import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import type { Page } from '@playwright/test';

import { installManifestText } from '../../../fixtures/install-bundle.js';
import { apiText, setupText } from '../../support/i18n.js';
import { INSTALL_SLUG, preparedProject, submittedBuilds, type Started, type SubmittedBuild } from '../../support/install.js';
import { ADMIN_LOCK, expect, test } from '../../support/test.js';
import { ADMIN_ORIGIN, ADMIN_PATH, E2E_PROJECT_ID } from '../../world.js';

// One admin test at a time (the emulators are one Firebase project): see ADMIN_LOCK.
test.describe.configure({ lock: ADMIN_LOCK });

/**
 * The admin opened on the public map's old `/admin/` after it moved to its own site (behaviour A160, DECISIONS-for-review.md
 * §210, lesson 675). A build it submits names a bundle there, which now answers 301: the build's `fetch` step, run here as
 * Cloud Build runs it, follows that one redirect to the project's admin site and no other. A tab that sees the move itself
 * submits nothing and names the new address.
 */

/** Where the project's own admin site is: what the redirect may go to, and what the card names. */
const ADMIN_SITE = `https://${E2E_PROJECT_ID}-admin.web.app`;
const BUNDLE_PATH = `${ADMIN_PATH}install/${INSTALL_SLUG}/`;
/** The image's `tar` is in the system folders, as in the build's Node image. */
const FIXED_PATH = '/usr/local/bin:/usr/bin:/bin';

const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

interface Bundle {
    readonly manifest: string;
    readonly server: Buffer;
}

/** A bundle whose server tarball is real: one file, its digest in the manifest the admin reads. */
function realBundle(dir: string): Bundle {
    mkdirSync(join(dir, 'source'), { recursive: true });
    writeFileSync(join(dir, 'source', 'server.txt'), 'the server');
    const tarball = join(dir, 'server.tgz');
    execFileSync('/usr/bin/tar', ['-czf', tarball, '-C', join(dir, 'source'), 'server.txt']);
    const server = readFileSync(tarball);
    const manifest = JSON.parse(installManifestText(E2E_PROJECT_ID)) as { files: Record<string, Record<string, unknown>> };
    const files = { ...manifest.files, server: { name: 'server.tgz', bytes: server.length, sha256: sha(server) } };
    return { manifest: JSON.stringify({ ...manifest, files }), server };
}

async function listen(listener: RequestListener): Promise<{ readonly server: Server; readonly origin: string }> {
    const server = createServer(listener);
    await new Promise<void>((ready) => {
        server.listen(0, '127.0.0.1', ready);
    });
    return { server, origin: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}` };
}

/** The admin's own site: the bundle's files at their path, nothing else. */
function adminSite({ manifest, server }: Bundle): RequestListener {
    const files = new Map<string, string | Buffer>([
        [`${BUNDLE_PATH}manifest.json`, manifest],
        [`${BUNDLE_PATH}server.tgz`, server],
    ]);
    return (request, response) => {
        const file = files.get(request.url ?? '');
        response.writeHead(file === undefined ? 404 : 200).end(file);
    };
}

interface StepRun {
    readonly code: number;
    readonly stdout: string;
    readonly stderr: string;
}

/** Runs the build's own `fetch` step: its program and its environment, the two sites' addresses the loopback ones. */
function runFetch(build: SubmittedBuild, workspace: string, sites: { readonly old: string; readonly own: string }): Promise<StepRun> {
    const [step] = build.request.steps;
    const named = (text: string): string =>
        text.replaceAll(/\$\{(_\w+)\}/g, (_match, name: string) => build.substitutions[name] ?? '').replace('/workspace', workspace);
    const env = Object.fromEntries(
        (step?.env ?? []).map((pair) => [pair.slice(0, pair.indexOf('=')), named(pair.slice(pair.indexOf('=') + 1))]),
    );
    expect(env['HCM_REDIRECT_ORIGIN'], 'the build allows one redirect: to the admin site of its project').toBe(ADMIN_SITE);
    const bundle = new URL(String(env['HCM_BUNDLE_URL']));
    const local = { HCM_BUNDLE_URL: `${sites.old}${bundle.pathname}`, HCM_REDIRECT_ORIGIN: sites.own, HCM_WORKSPACE: workspace };
    return new Promise((resolve) => {
        execFile(
            process.execPath,
            [...(step?.args ?? [])],
            { env: { PATH: FIXED_PATH, ...env, ...local, HCM_FETCH_WAITS: '0,0,0' } },
            (error, stdout, stderr) => {
                resolve({ code: error === null ? 0 : Number(error.code ?? 1), stdout, stderr });
            },
        );
    });
}

function installServer(started: Started, lang: 'ro' | 'en') {
    return started.deploy.getByRole('button', { name: setupText(lang, 'adminSetup.install.server.action') });
}

async function serverBuilds(upstream: Parameters<typeof submittedBuilds>[0]): Promise<SubmittedBuild[]> {
    return (await submittedBuilds(upstream)).filter((build) => build.target === 'server');
}

/** The admin's own site in the e2e world: the same server on its other loopback name. */
const OWN_ORIGIN = ADMIN_ORIGIN.replace('127.0.0.1', 'localhost');

/** The old address answers 301 from now on: the release file to the project's admin site, the page to the e2e world's own. */
async function moveAdmin(page: Page): Promise<void> {
    await page.route(`${ADMIN_ORIGIN}${ADMIN_PATH}runtime.json`, (route) =>
        route.fulfill({ status: 301, headers: { location: `${ADMIN_SITE}${ADMIN_PATH}runtime.json` } }),
    );
    await page.route(
        (url) => url.origin === ADMIN_ORIGIN && url.pathname === ADMIN_PATH,
        (route) => route.fulfill({ status: 301, headers: { location: route.request().url().replace(ADMIN_ORIGIN, OWN_ORIGIN) } }),
    );
}

test(
    "A build submitted from the old address reads its files through the one redirect to the admin's own site",
    { tag: '@S-A160-HAPPY-OLD-ADDRESS-INSTALL' },
    async ({ page, lang, consent, inputBudget, setupBudget, upstream, serverDeployment }, testInfo) => {
        await serverDeployment.hide();
        const bundle = realBundle(testInfo.outputPath('bundle'));
        const started = await preparedProject({
            ...{ page, lang, consent, setupBudget, upstream, signInBudget: inputBudget.flow('signIn', 1) },
            signInConsent: inputBudget.flow('signInConsent', 1),
            manifest: bundle.manifest,
        });
        await setupBudget.inputs('deploy').click(installServer(started, lang));
        await expect.poll(async () => (await serverBuilds(upstream)).length).toBe(1);
        const [build] = (await serverBuilds(upstream)) as [SubmittedBuild];

        const own = await listen(adminSite(bundle));
        const old = await listen((request, response) => {
            response.writeHead(301, { location: `${own.origin}${request.url ?? ''}` }).end();
        });
        try {
            const workspace = testInfo.outputPath('workspace');
            const followed = await runFetch(build, workspace, { old: old.origin, own: own.origin });
            expect(followed).toMatchObject({ code: 0, stderr: '' });
            expect(followed.stdout).toContain('server.tgz checked and unpacked');
            expect(readFileSync(join(workspace, 'server', 'server.txt'), 'utf8')).toBe('the server');

            // The same redirect, to an address that is not the project's admin site: the step stops and says where it went.
            const refused = await runFetch(build, testInfo.outputPath('refused'), { old: old.origin, own: ADMIN_SITE });
            expect(refused.code).toBe(1);
            expect(refused.stderr).toContain(`manifest.json: redirected to ${own.origin}`);
        } finally {
            old.server.close();
            own.server.close();
        }
    },
);

test(
    'A tab left on the old address after the move submits nothing and names the new one',
    { tag: '@S-A160-BAD-STALE-OLD-ADDRESS-TAB' },
    async ({ page, lang, consent, inputBudget, setupBudget, upstream, serverDeployment, consoleErrors }) => {
        await serverDeployment.hide();
        const started = await preparedProject({
            ...{ page, lang, consent, setupBudget, upstream, signInBudget: inputBudget.flow('signIn', 1) },
            signInConsent: inputBudget.flow('signInConsent', 1),
        });
        await moveAdmin(page);

        await setupBudget.inputs('deploy').click(installServer(started, lang));

        const release = `${ADMIN_SITE}${ADMIN_PATH}`;
        await expect(started.deploy).toContainText(apiText(lang, 'apiError.install.adminOutdated', { release }));
        expect(await serverBuilds(upstream)).toEqual([]);
        // The page's own policy (connect-src) stops the look that would follow the redirect off the site; the other look sees it.
        expect(consoleErrors.takeMatching(/Content Security Policy/).length).toBeGreaterThan(0);

        // The reload it asks for lands on the admin's own site.
        await page.reload();
        await expect(page).toHaveURL((url) => url.origin === OWN_ORIGIN && url.pathname === ADMIN_PATH);
        consoleErrors.takeMatching(/Content Security Policy/);
    },
);
