import { expect, test } from '../../support/content-test.js';
import { seedPublicCity } from '../../support/flows.js';
import { photosText, seedPhoto, servePhotoImages } from '../../support/photos.js';

/**
 * A photo's credit is as long as a layer's author and source may be (200 characters, `MAX_CREDIT`), so a layer's credit of
 * about 150 characters copied onto a photo saves; a longer paste stops at the field's limit instead of failing the save.
 */

const AT = new Date('2026-10-17T09:00:00.000Z');
const LAYER_CREDIT =
    'Planul Municipiului București ridicat și desenat de Serviciul Tehnic al Primăriei, ediția a doua revăzută, 1911, Arhivele Naționale ale României';

test(
    'A credit as long as a layer credit saves; a longer one stops at the field limit',
    {
        tag: ['@S-A30-HAPPY-CREDIT-LENGTH', '@S-A30-BAD-CREDIT-TOO-LONG'],
    },
    async ({ page, lang, content }) => {
        test.setTimeout(120_000);
        await servePhotoImages(page);
        await seedPublicCity(content, AT);
        await seedPhoto(content, { id: 'cv', title: 'Calea Victoriei' }, AT);
        await page.goto(content.address(lang, 'photos/cv', { map: false }));
        const credit = page
            .locator('hcm-admin-photo-editor')
            .getByLabel(photosText(lang, 'adminContent.photos.field.credit'), { exact: true });
        const save = page.getByRole('button', { name: photosText(lang, 'adminContent.photos.editor.save'), exact: true });

        expect(LAYER_CREDIT.length).toBeGreaterThan(140);
        await credit.fill(LAYER_CREDIT);
        await save.click();
        await expect(page.getByText(photosText(lang, 'adminContent.photos.saved')).first()).toBeVisible();
        await expect.poll(async () => (await content.document('photos/cv'))?.['credit']).toBe(LAYER_CREDIT);

        // A paste longer than 200 characters: the field keeps the first 200, and that saves.
        await credit.clear();
        await credit.pressSequentially('y'.repeat(230));
        await expect(credit).toHaveValue('y'.repeat(200));
        await save.click();
        await expect.poll(async () => (await content.document('photos/cv'))?.['credit']).toBe('y'.repeat(200));
    },
);
