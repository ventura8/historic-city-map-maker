import { twoDatesOf1980, type Json } from '../../fixtures/manifest.js';
import { expect, test } from '../../support/test.js';
import { openViewer, serveManifest, t } from '../../support/viewer.js';

test(
    'Years with only map pictures carry a labelled hollow mark; layer years do not',
    { tag: ['@S-V04-HAPPY-PICTURES-ONLY-MARK', '@S-V04-BAD-PICTURES-MARK-ON-LAYER-YEAR'] },
    async ({ page, lang }) => {
        const manifest = twoDatesOf1980();
        const [photo] = manifest['photos'] as [Json];
        manifest['unplaced'] = [
            {
                id: 'blaremberg',
                title: { ro: 'Blaremberg' },
                kind: 'map',
                year: 1842,
                credit: 'Archive',
                license: 'PD',
                links: [],
                image: photo['image'],
            },
        ];
        await serveManifest(page, manifest);
        await openViewer(page, { lang });
        const marks = page.locator('hcm-timeline .stop .pictures-mark');
        await expect(marks).toHaveCount(1);
        await expect(marks).toHaveAttribute('aria-label', t(lang, 'timeline.picturesOnly'));
        const pill = page.getByRole('slider', { name: t(lang, 'timeline.label'), exact: true });
        await pill.press('End');
        await pill.press('ArrowLeft');
        await expect(pill).not.toHaveAttribute('aria-valuetext', new RegExp(t(lang, 'timeline.picturesOnly')));
    },
);
