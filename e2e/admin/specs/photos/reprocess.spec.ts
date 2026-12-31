import { expectStateSound } from '../../../support/state-check.js';
import { adminVisit } from '../../../tour/states.js';
import { expect, test } from '../../support/content-test.js';
import { photosText, seedPhoto, seedPhotosCity, servePhotoImages } from '../../support/photos.js';

const AT = new Date('2026-12-31T09:00:00.000Z');

test(
    'A missing original explains why Process again cannot work and opens Replace image',
    { tag: ['@S-A37-BAD-REPROCESS-ORIGINAL'] },
    async ({ page, lang, content, consoleErrors }) => {
        await servePhotoImages(page);
        await seedPhotosCity(content, AT);
        await seedPhoto(
            content,
            {
                id: 'kept',
                title: 'Calea Victoriei',
                extra: {
                    published: true,
                    original: {
                        path: `originals/photos/${content.city}/kept/missing.jpg`,
                        contentType: 'image/jpeg',
                        bytes: 4,
                        sha256: 'a'.repeat(64),
                    },
                },
            },
            AT,
        );
        await page.goto(content.address(lang, 'photos/kept', { map: false }));
        await page.getByRole('button', { name: photosText(lang, 'adminContent.photos.reprocess.action') }).click();
        const message = page.getByText(photosText(lang, 'adminContent.photos.reprocess.missing'));
        await expect(message).toBeVisible();
        expect(consoleErrors.takeMatching(/status of 404.*photos-reprocess/)).toHaveLength(1);
        await expectStateSound(page, adminVisit('photos.reprocess-missing', lang));
        const chooser = page.waitForEvent('filechooser');
        await message
            .locator('..')
            .getByRole('button', { name: photosText(lang, 'adminContent.photos.editor.replace') })
            .click();
        expect((await chooser).isMultiple()).toBe(false);
        expect(await content.document('photos/kept')).toMatchObject({ published: true, processing: 'done' });
    },
);
