// M20's elements (docs/research/M20-import-local.md §8): the Upload view's Import local files card and an archive's report, over a
// fake feed that a fake app's Imagery store hands out, as the admin's `ImageryIntents.archive` does.
import { axeViolations } from '@hcm/test-support/axe';
import { html, type LitElement } from 'lit';
import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import type { SeriesProgressPort } from '../../../src/admin/archive/archive-port.js';
import { sizeText } from '../../../src/admin/archive/archive-element.js';
import { archiveName, pickedFiles } from '../../../src/admin/archive/hcm-archive-panel.js';
import { defineArchiveElements } from '../../../src/admin/archive/define.js';
import { HcmLayerChoice } from '../../../src/admin/archive/hcm-layer-choice.js';
import { overallPercent, stateText, totalText } from '../../../src/admin/archive/series-text.js';
import { cleanup, fixture, typed } from '../../helpers.js';
import { ARCHIVE, FakeHost, SERIES, button, panel, report, settled, t, view } from './archive-world.js';
import { deep, deepAll, deepText, updated } from '../shell/fake-app.js';

await defineArchiveElements();
await defineArchiveElements();

const progress = (more: Partial<SeriesProgressPort>): SeriesProgressPort => ({
    ...{ versionId: 'job-0', state: 'processing', jobStatus: 'queued', waitReason: null, step: null, progress: null },
    ...{ help: null, errorM: null, thresholdM: null, ...more },
});

describe('<hcm-archive-panel>', () => {
    afterEach(cleanup);

    it('happyPath_aConnectedWorkerOpensItsImportPageAndTheArchivesOpenTheirReports @S-A121-HAPPY-PANEL', async () => {
        const host = new FakeHost();
        const element = await panel(host);

        const fallback = deep(element, 'a[data-fallback]') as HTMLAnchorElement;
        expect([fallback.href, fallback.target]).toEqual(['http://127.0.0.1:8765/import?lat=44.4300', '_blank']);
        expect(deepAll(element, 'hcm-button[data-choose]').map((each) => each.textContent.trim())).toEqual([
            t('adminArchive.local.folder'),
            t('adminArchive.local.zip'),
        ]);
        expect((deep(element, `a[data-archive="${ARCHIVE}"]`) as HTMLAnchorElement).getAttribute('href')).toBe(
            `#/imagery/archive/${ARCHIVE}`,
        );
        expect(deepText(element)).toContain(t('adminArchive.row', { series: '64', files: '5,703', size: sizeText('en', 9_000_000_000) }));
        expect(await axeViolations(element)).toEqual([]);
        element.remove();
        expect(host.feed.calls).toEqual(['start', 'stop']);
    });

    it('badPath_noWorkerSaysToStartItFirstAndAFailedListOffersTryAgain @S-A121-BAD-NO-WORKER', async () => {
        const host = new FakeHost(view({ connected: false, archives: [] }));
        const element = await panel(host, 'ro');

        expect(deepAll(element, '[data-choose]')).toHaveLength(0);
        expect(deep(element, '[data-state="no-worker"]').textContent).toBe(t('adminArchive.noWorker', undefined, 'ro'));
        expect(deep(element, '[data-state="no-archives"]').textContent).toBe(t('adminArchive.none', undefined, 'ro'));
        host.feed.set({ status: 'error', failure: { kind: 'unavailable', code: 'unavailable' } });
        await updated(element);
        deep(deep(element, 'hcm-button'), 'button').click();
        expect(host.feed.calls).toContain('retry');
    });

    it('happyPath_aFolderPickedInThisTabGoesToTheWorkerWithItsProgressAndCancel @S-A121-HAPPY-LOCAL-TAB', async () => {
        const host = new FakeHost();
        const element = await panel(host);
        const input = deep(element, 'input[data-pick="folder"]') as HTMLInputElement;
        const picked = new DataTransfer();
        picked.items.add(new File(['a'], '1911.jpg'));
        input.files = picked.files;
        input.dispatchEvent(new Event('change'));

        host.feed.set({ local: { phase: 'upload', percent: 42, done: 0, total: 1, error: null } });
        await settled(element);
        const sending = deep(element, '[data-local="upload"] [role="status"]').textContent;
        host.feed.set({ local: { phase: 'scan', percent: 2, done: 120, total: 5703, error: null } });
        await settled(element);
        const reading = deep(element, '[data-local="scan"] [role="status"]').textContent;
        expect((deepAll(element, 'hcm-button[data-choose]')[0] as HTMLElement & { disabled: boolean }).disabled).toBe(true);
        deepAll(element, '[data-local="scan"] hcm-button')[0]?.click();
        expect(await axeViolations(element)).toEqual([]);

        expect(host.feed.calls).toContain('importLocal folder 1911.jpg 1911.jpg');
        expect(host.feed.calls).toContain('cancelLocal');
        expect(sending).toBe(t('adminArchive.local.upload', { percent: '42' }));
        expect(reading).toBe(t('adminArchive.local.scan', { done: '120', total: '5,703', percent: '2' }));
    });

    it.each([
        ['notPaired', 'adminArchive.local.notPaired'],
        ['unreachable', 'adminArchive.local.unreachable'],
        ['refused', 'adminArchive.local.refused'],
    ] as const)('badPath_anImportThatStopped_%s_saysWhy @S-A121-BAD-LOCAL-TAB', async (error, key) => {
        const host = new FakeHost(view({ local: { phase: 'failed', percent: 0, done: 0, total: 0, error } }));
        const element = await panel(host);

        expect(deep(element, '[data-local="failed"]').textContent).toBe(t('adminArchive.local.failed', { why: t(key) }));
    });

    it('badPath_aScanErrorCodeIsShownAsItCame_andCancelledAndDoneSaySo', async () => {
        const host = new FakeHost(view({ local: { phase: 'failed', percent: 0, done: 0, total: 0, error: 'apiError.internal' } }));
        const element = await panel(host);
        expect(deep(element, '[data-local="failed"]').textContent).toContain('apiError.internal');
        host.feed.set({ local: { phase: 'cancelled', percent: 0, done: 0, total: 0, error: null } });
        await settled(element);
        expect(deep(element, '[data-local="cancelled"]').textContent).toBe(t('adminArchive.local.cancelled'));
        host.feed.set({ local: { phase: 'done', percent: 100, done: 0, total: 0, error: null } });
        await settled(element);
        expect(deep(element, '[data-local="done"]').textContent).toBe(t('adminArchive.local.done'));
        deep(element, 'hcm-button[data-choose="zip"]').click();
    });

    it('happyPath_anArchiveThatArrivesWhileTheCardIsOpenOpensItsReport @S-A121-HAPPY-BUDGET', async () => {
        const host = new FakeHost();
        const element = await panel(host);
        const opened: string[] = [];
        element.addEventListener('hcm-archive-arrived', (event) => opened.push((event as CustomEvent<{ id: string }>).detail.id));
        const fresh = { id: 'ar-ffffffffffffffff', name: 'more.zip', files: 1, bytes: 1, series: 1, imported: false };

        host.feed.set({ archives: [fresh, ...host.state.archives] });
        await updated(element);
        host.feed.set({ archives: [{ ...fresh, id: 'ar-eeeeeeeeeeeeeeee', imported: true }, fresh, ...host.state.archives] });
        await updated(element);

        expect(opened).toEqual(['ar-ffffffffffffffff']);
    });

    it('badPath_anOlderArchiveThatComesIntoViewAfterADeleteOpensNothing @S-A121-BAD-DELETE-ARCHIVE-NEXT', async () => {
        const host = new FakeHost();
        const element = await panel(host);
        const opened: string[] = [];
        element.addEventListener('hcm-archive-arrived', (event) => opened.push((event as CustomEvent<{ id: string }>).detail.id));
        const older = { id: 'ar-1111111111111111', name: 'older.zip', files: 1, bytes: 1, series: 1, imported: false };

        host.feed.set({ archives: [...host.state.archives, older] });
        await updated(element);
        host.feed.set({ archives: [] });
        await updated(element);

        expect(opened).toEqual([]);
    });

    it('badPath_noAppOrAChunkThatDoesNotLoadShowsTheTitleAlone', async () => {
        const failing = new FakeHost();
        failing.fails = true;
        const element = await panel(failing);
        const alone = await panel(null);

        expect(deepAll(element, '[data-choose]')).toHaveLength(0);
        expect(deepText(alone)).toContain(t('adminArchive.title'));
    });
});

describe('<hcm-archive-panel>: file inputs and drag-and-drop', () => {
    afterEach(cleanup);

    it('happyPath_archiveInputsAreLabelledAndAcceptDragAndDrop', async () => {
        const host = new FakeHost();
        const element = await panel(host);
        const folderInput = deep(element, 'input[data-pick="folder"]') as HTMLInputElement;
        const zipInput = deep(element, 'input[data-pick="zip"]') as HTMLInputElement;
        const section = deep(element, '[data-archive-panel]');

        expect(folderInput.hidden).toBe(false);
        expect(folderInput.getAttribute('aria-hidden')).toBe('true');
        expect(folderInput.tabIndex).toBe(-1);
        expect(zipInput.hidden).toBe(false);
        expect(zipInput.getAttribute('aria-hidden')).toBe('true');
        expect(zipInput.tabIndex).toBe(-1);

        const zipTransfer = new DataTransfer();
        zipTransfer.items.add(new File(['zip'], 'maps.zip', { type: 'application/zip' }));
        section.dispatchEvent(new DragEvent('dragover', { dataTransfer: zipTransfer, cancelable: true }));
        expect(section.hasAttribute('data-over')).toBe(true);
        section.dispatchEvent(new DragEvent('dragleave'));
        expect(section.hasAttribute('data-over')).toBe(false);
        section.dispatchEvent(new DragEvent('drop', { dataTransfer: zipTransfer, cancelable: true }));

        const folderTransfer = new DataTransfer();
        folderTransfer.items.add(new File(['tif'], 'a.tif', { type: 'image/tiff' }));
        section.dispatchEvent(new DragEvent('drop', { dataTransfer: folderTransfer, cancelable: true }));

        expect(host.feed.calls.filter((call) => call.startsWith('importLocal'))).toEqual([
            'importLocal zip maps.zip maps.zip',
            'importLocal folder a.tif a.tif',
        ]);

        host.feed.set({ connected: false });
        await updated(element);
        section.dispatchEvent(new DragEvent('drop', { dataTransfer: zipTransfer, cancelable: true }));
        expect(host.feed.calls.filter((call) => call.startsWith('importLocal'))).toHaveLength(2);
    });
});

describe('<hcm-archive-report>', () => {
    afterEach(cleanup);

    it('happyPath_theReportItsSeriesTheTotalAndOneImport @S-A121-HAPPY-IMPORT', async () => {
        const host = new FakeHost();
        const element = await report(host);
        const text = deepText(element);

        expect(host.feed.calls).toEqual(['start', `open ${ARCHIVE}`]);
        expect(text).toContain(t('adminArchive.action.grid', { files: '4,545' }));
        expect(text).toContain(t('adminArchive.action.skip', { reason: t('adminArchive.reason.do-not-publish') }));
        expect(text).toContain('IPB 1974, 1962–1978');
        expect(text).toContain(t('adminArchive.total', { jobs: '2', size: sizeText('en', 2_000_000_000) }));
        expect(deep(element, '[data-rights="needs-confirmation"]').textContent).toBe(t('adminArchive.rights.needs-confirmation'));
        expect(await axeViolations(element)).toEqual([]);

        const id = SERIES[0]?.seriesId ?? '';
        const title = deep(element, `#${id}-title`) as HTMLInputElement;
        title.value = 'Planul IGA';
        title.dispatchEvent(new Event('input'));
        const year = deep(element, `#${id}-year`) as HTMLInputElement;
        year.value = '1912';
        year.dispatchEvent(new Event('input'));
        deep(deep(element, `[data-series="${id}"]`), 'hcm-switch').dispatchEvent(
            new CustomEvent('hcm-change', { detail: { checked: false } }),
        );
        const by = deep(element, `#${SERIES[1]?.seriesId ?? ''}-rights`) as HTMLInputElement;
        by.value = 'Idei Urbane';
        deep(button(element, '[data-confirm-rights]'), 'button').click();
        deep(button(element, '[data-import]'), 'button').click();

        expect(host.feed.calls.slice(2)).toEqual([
            `title ${id} Planul IGA`,
            `year ${id} 1912`,
            `include ${id} false`,
            `rights ${SERIES[1]?.seriesId ?? ''} Idei Urbane`,
            'import',
        ]);
        host.feed.set({ result: { today: 2, waiting: 0 }, importing: true });
        await updated(element);
        expect(deep(element, '[data-result]').textContent).toBe(t('adminArchive.imported', { today: '2' }));
        expect(button(element, '[data-import]').disabled).toBe(true);
    });

    it('badPath_aYearALayerCannotShowDisablesImportAndSaysWhy @S-A121-BAD-YEAR-EMPTY', async () => {
        const id = SERIES[0]?.seriesId ?? '';
        const base = view();
        const host = new FakeHost(
            view({ edits: { ...base.edits, [id]: { include: true, title: 'Plan 0', year: '', confirmedBy: null, replaces: null } } }),
        );
        const element = await report(host);

        expect(button(element, '[data-import]').disabled).toBe(true);
        expect(deep(element, `[data-series="${id}"] [data-year-help]`).textContent).toBe(t('adminArchive.yearInvalid'));
        host.feed.set({ edits: {}, refusal: { key: 'apiError.imagery.archiveImported' } });
        await updated(element);
        expect(deep(element, '[data-total]').textContent).toBe(t('adminArchive.totalNone'));
        expect(deep(element, '[role="alert"] .alert').textContent).not.toBe('');
        const confirmed = new FakeHost(
            view({
                edits: {
                    [SERIES[1]?.seriesId ?? '']: {
                        include: true,
                        title: 'IPB 1974',
                        year: '1974',
                        confirmedBy: 'Idei Urbane',
                        replaces: null,
                    },
                },
            }),
        );
        const other = await report(confirmed, true);
        expect(deep(other, '[data-rights-confirmed]').textContent).toBe(t('adminArchive.rights.confirmed', { by: 'Idei Urbane' }));
        expect(button(other, '[data-import]').disabled).toBe(true);
        expect(deep(other, '[data-total]').textContent).toBe(totalText('en', SERIES.slice(1, 2)));
        expect(totalText('en', SERIES.slice(1, 2))).not.toContain('days');
    });

    it('happyPath_anImportedArchiveShowsEachSeriesWhereItStandsAndOpensItsVersion @S-A121-HAPPY-PROGRESS', async () => {
        const base = view();
        const open = {
            ...base.open,
            id: ARCHIVE,
            status: 'ready' as const,
            report: {
                ...base.open?.report,
                ...{ name: 'harti.zip', files: 1, bytes: 1, series: SERIES, skipped: [], imported: true },
                importedSeries: [SERIES[0]?.seriesId ?? '', SERIES[1]?.seriesId ?? ''],
            },
        };
        const host = new FakeHost(
            view({
                open,
                progress: {
                    [SERIES[0]?.seriesId ?? '']: progress({ state: 'awaiting_approval', errorM: 4.2, thresholdM: 15 }),
                    [SERIES[1]?.seriesId ?? '']: progress({
                        state: 'needs_gcps',
                        help: { reason: 'frame-not-found', note: 'no neat line' },
                    }),
                },
            }),
        );
        const element = await report(host);

        expect(deepAll(element, '[data-progress]')).toHaveLength(2);
        expect(deepAll(element, '[data-import]')).toHaveLength(0);
        expect(deep(element, '[data-overall]').textContent).toBe(t('adminArchive.local.overall', { percent: '100' }));
        expect(deepText(element)).toContain(t('adminArchive.state.approval', { error: '4.2', threshold: '15' }));
        expect(deepText(element)).toContain(t('adminArchive.state.points', { note: t('adminArchive.help.frame-not-found') }));
        expect((deep(element, '[data-progress] a') as HTMLAnchorElement).getAttribute('href')).toBe('#/imagery/version/job-0');
        expect(await axeViolations(element)).toEqual([]);
    });

    it('badPath_loadingNotFoundAndAFailedReport @S-A121-BAD-NOT-FOUND', async () => {
        const host = new FakeHost(view({ open: { id: ARCHIVE, status: 'loading', report: null } }));
        const element = await report(host);
        expect(deepAll(element, 'hcm-loading-indicator')).toHaveLength(1);

        host.feed.set({ open: { id: ARCHIVE, status: 'ready', report: null } });
        await updated(element);
        expect(deep(element, '[data-state="not-found"]').textContent).toBe(t('adminArchive.notFound'));
        host.feed.set({ open: { id: ARCHIVE, status: 'error', report: null }, failure: { kind: 'unavailable', code: 'unavailable' } });
        await updated(element);
        deep(deep(element, 'hcm-button'), 'button').click();
        (element as LitElement & { archive: string }).archive = '';
        await updated(element);
        expect(host.feed.calls).toEqual(['start', `open ${ARCHIVE}`, 'retry', 'open null']);
    });
});

describe('<hcm-archive-report>, unclear rights', () => {
    afterEach(cleanup);

    it('happyPath_markingRightsUnclearCallsIntentAndShowsTheNote @S-A121-HAPPY-RIGHTS-UNCLEAR', async () => {
        const host = new FakeHost();
        const element = await report(host);
        deep(button(element, '[data-mark-rights-unclear]'), 'button').click();
        expect(host.feed.calls).toContain(`rightsUnclear ${SERIES[1]?.seriesId ?? ''}`);

        host.feed.set({
            edits: {
                ...view().edits,
                [SERIES[1]?.seriesId ?? '']: {
                    include: true,
                    title: 'Plan 1974',
                    year: '1974',
                    confirmedBy: null,
                    unclearRights: true,
                    replaces: null,
                },
            },
        });
        await updated(element);
        expect(deep(element, '[data-rights-unclear]').textContent).toBe(t('adminArchive.rights.unclearConfirmed'));
    });
});

describe('<hcm-archive-report>, the rest', () => {
    afterEach(cleanup);

    it('happyPath_aSeriesStartedOverIsOfferedAgainBelowTheOthersProgress @S-A125-HAPPY-DELETE-VERSION', async () => {
        const base = view();
        const first = SERIES[0]?.seriesId ?? '';
        const open = {
            ...base.open,
            id: ARCHIVE,
            status: 'ready' as const,
            report: {
                ...{ name: 'harti.zip', files: 1, bytes: 1, series: SERIES, skipped: [], imported: true },
                importedSeries: [first],
            },
        };
        const host = new FakeHost(view({ open, progress: { [first]: progress({ state: 'awaiting_approval' }) } }));
        const element = await report(host);

        expect(deepAll(element, '[data-progress]').map((row) => row.getAttribute('data-progress'))).toEqual([first]);
        expect(deepAll(element, '[data-series]').map((row) => row.getAttribute('data-series'))).toEqual([
            SERIES[1]?.seriesId,
            SERIES[2]?.seriesId,
        ]);
        expect(deepAll(element, '[data-import]')).toHaveLength(1);
        expect(await axeViolations(element)).toEqual([]);
    });

    it('badPath_noAppNoArchiveNoSkippedFilesASeriesWithoutEditAndAProgressWithoutVersion', async () => {
        const alone = await settled(await fixture<LitElement>(html`<hcm-archive-report locale="en"></hcm-archive-report>`));
        expect(deepAll(alone, 'hcm-loading-indicator')).toHaveLength(1);

        const report = { name: 'harti.zip', files: 1, bytes: 1, series: SERIES, skipped: [], imported: false, importedSeries: [] };
        const host = new FakeHost(view({ open: { id: ARCHIVE, status: 'ready', report }, edits: {} }));
        const element = await settled(await fixture<LitElement>(html`<hcm-archive-report .app=${host} locale="en"></hcm-archive-report>`));
        expect(host.feed.calls).toEqual(['start', 'open null']);
        expect(deepAll(element, '[data-skipped]')).toHaveLength(0);
        expect(deepAll(element, 'hcm-switch')).toHaveLength(0);

        const id = SERIES[0]?.seriesId ?? '';
        host.feed.set({
            open: { id: ARCHIVE, status: 'ready', report: { ...report, imported: true } },
            progress: { [id]: progress({ versionId: null }) },
        });
        await updated(element);
        expect(deepAll(element, '[data-progress] a')).toHaveLength(0);
    });
});

describe('stateText', () => {
    it('happyPath_everyStateInOneLine', () => {
        const lines = [
            progress({ waitReason: 'daily' }),
            progress({}),
            progress({ jobStatus: 'running', step: 'place', progress: 0.25 }),
            progress({ jobStatus: 'starting' }),
            progress({ state: 'needs_gcps' }),
            progress({ state: 'awaiting_approval', errorM: 31.04 }),
            progress({ state: 'publishing' }),
            progress({ state: 'published' }),
            progress({ state: 'failed' }),
            progress({ state: 'rejected' }),
            progress({ state: null }),
        ].map((each) => stateText('en', each));

        expect(lines).toEqual([
            t('adminArchive.state.daily'),
            t('adminArchive.state.queued'),
            t('adminArchive.state.running', { step: 'place', percent: '25' }),
            t('adminArchive.state.running', { step: '…', percent: '0' }),
            t('adminArchive.state.points', { note: t('adminArchive.help.low-confidence') }),
            t('adminArchive.state.approvalNoScale', { error: '31' }),
            t('adminArchive.state.publishing'),
            t('adminArchive.state.published'),
            t('adminArchive.state.failed'),
            t('adminArchive.state.cancelled'),
            t('adminArchive.state.queued'),
        ]);
        expect(sizeText('en', 512)).toBe('512 byte');
    });
});

describe('overallPercent', () => {
    it('happyPath_aRunningSeriesCountsItsShareAndAnEndedOneAllOfIt', () => {
        expect(overallPercent([progress({ state: 'processing', progress: 0.5 }), progress({ state: 'published' })])).toBe(75);
        expect(overallPercent([progress({ state: null, progress: null })])).toBe(0);
    });

    it('badPath_noSeriesIsNothingDone', () => {
        expect(overallPercent([])).toBe(0);
    });
});

describe('the picked files', () => {
    it('happyPath_aFolderKeepsEachFilesPathAndIsNamedByItsTopFolder', () => {
        const inFolder = { webkitRelativePath: 'Harti/1911.jpg', name: '1911.jpg' } as File;

        expect(pickedFiles([inFolder]).map((each) => each.path)).toEqual(['Harti/1911.jpg']);
        expect([archiveName('Harti/1911.jpg', 'folder'), archiveName('harti.zip', 'zip'), archiveName('a.jpg', 'folder')]).toEqual([
            'Harti',
            'harti.zip',
            'a.jpg',
        ]);
    });

    it('badPath_noListAndAnEmptyPickSendNothing', async () => {
        expect(pickedFiles(null)).toEqual([]);
        const host = new FakeHost(view({ local: { phase: 'failed', percent: 0, done: 0, total: 0, error: null } }));
        const element = await panel(host);
        const input = deep(element, 'input[data-pick="zip"]') as HTMLInputElement;
        input.dispatchEvent(new Event('change'));

        expect(host.feed.calls.filter((call) => call.startsWith('importLocal'))).toEqual([]);
        expect(deep(element, '[data-local="failed"]').textContent).toBe(t('adminArchive.local.failed', { why: '' }));
    });
});

describe('<hcm-archive-panel>: the list filter', () => {
    afterEach(() => {
        cleanup();
        history.replaceState(null, '', location.pathname);
    });

    const TWO = [
        { id: ARCHIVE, name: 'harti.zip', files: 5703, bytes: 9_000_000_000, series: 64, imported: false },
        { id: 'ar-planuri-1911', name: 'planuri-1911', files: 12, bytes: 2_000_000, series: 1, imported: true },
    ];

    it('happyPath_typingAnArchiveNameKeepsOnlyThatArchive', async () => {
        const element = await panel(new FakeHost(view({ archives: TWO, open: null })));

        await userEvent.type(deep(deep(element, 'hcm-list-filter'), 'input'), 'planuri');
        await updated(element);
        expect(deepAll(element, 'ul.rows > li')).toHaveLength(1);
        expect(deep(element, 'ul.rows > li').textContent).toContain('planuri-1911');
    });

    it('badPath_noArchiveMatchesSaysSo', async () => {
        const element = await panel(new FakeHost(view({ archives: TWO, open: null })));

        await userEvent.type(deep(deep(element, 'hcm-list-filter'), 'input'), 'nimic');
        await updated(element);
        expect(deepAll(element, 'ul.rows > li')).toEqual([]);
        expect(deepText(element)).toContain('Nothing in the list matches “nimic”.');
    });
});

describe('<hcm-archive-report>: Replace existing layer', () => {
    it('happyPath_aSeriesReplacesAnExistingLayerPickedFromTheList @S-A120-HAPPY-REPLACE-PICK', async () => {
        const id = SERIES[0]?.seriesId ?? '';
        const base = view();
        const layers = [{ id: 'plan-1911', label: 'Planul 1911', year: 1911, licence: null, credit: null }];
        const edits = { ...base.edits, [id]: { include: true, title: 'Plan 0', year: '1911', confirmedBy: null, replaces: 'plan-1911' } };
        const host = new FakeHost(view({ layers, edits }));
        const element = await report(host);
        const choice = typed(deep(element, `#${id}-replaces`), HcmLayerChoice);

        expect(choice.value).toBe('plan-1911');
        expect(deepText(element)).toContain('Planul 1911, 1911');
        expect(deepText(element)).toContain(t('adminArchive.replacesHelp'));
        expect(await axeViolations(element)).toEqual([]);
        // A real click opens the list in the page, and a click on an option chooses it (2026-12-05: a native select never opened).
        deep(choice, 'button').click();
        await updated(choice);
        expect(deepAll(choice, '[role="option"]')).toHaveLength(2);
        deep(choice, '[data-value=""]').click();
        await updated(element);
        deep(choice, 'button').click();
        await updated(choice);
        deep(choice, '[data-value="plan-1911"]').click();
        await updated(element);
        expect(host.feed.calls.slice(2)).toEqual([`replaces ${id} null`, `replaces ${id} plan-1911`]);
    });

    it('happyPath_aReplacementShowsTheLayersYearCreditAndRightsReadOnlyAndImports @S-A120-HAPPY-REPLACE-RIGHTS', async () => {
        const series = SERIES.find((each) => each.rights.state === 'needs-confirmation') ?? SERIES[0];
        const id = series?.seriesId ?? '';
        const base = view();
        const layers = [{ id: 'plan-2000', label: 'Bucuresti actual', year: 2000, licence: 'PD' as const, credit: 'Primăria' }];
        const edits = { [id]: { include: true, title: 'Plan', year: '', confirmedBy: null, replaces: 'plan-2000' } };
        const element = await report(new FakeHost(view({ layers, edits: { ...base.edits, ...edits } })));
        const year = deep(element, `#${id}-year`) as HTMLInputElement;

        expect(year.value).toBe('2000');
        expect(year.readOnly).toBe(true);
        expect(deepText(element)).toContain(
            t('adminArchive.replaced.kept', { year: '2000', credit: 'Primăria', licence: t('adminArchive.licence.PD') }),
        );
        expect(deepAll(element, '[data-confirm-rights]')).toHaveLength(0);
        expect((deep(element, '[data-import]') as HTMLButtonElement & { disabled: boolean }).disabled).toBe(false);
        expect(await axeViolations(element)).toEqual([]);
    });

    it('badPath_aReplacedLayerWithoutRightsStillAsksForThem @S-A120-BAD-REPLACE-RIGHTS', async () => {
        const series = SERIES.find((each) => each.rights.state === 'needs-confirmation');
        const id = series?.seriesId ?? '';
        const base = view();
        const layers = [{ id: 'plan-2000', label: 'Bucuresti actual', year: 2000, licence: null, credit: null }];
        const edits = { [id]: { include: true, title: 'Plan', year: '', confirmedBy: null, replaces: 'plan-2000' } };
        const element = await report(new FakeHost(view({ layers, edits: { ...base.edits, ...edits } })));

        expect(series).toBeDefined();
        expect(deepText(element)).toContain(t('adminArchive.replaced.noRights', { year: '2000' }));
        expect(deepAll(element, '[data-confirm-rights]')).toHaveLength(1);
    });

    it('badPath_aCityWithoutLayersOffersNoReplacement @S-A120-BAD-REPLACE-PICK', async () => {
        const element = await report(new FakeHost());

        expect(deepAll(element, '[data-replaces]')).toHaveLength(0);
        expect(deepText(element)).not.toContain(t('adminArchive.fieldReplaces'));
    });
});
