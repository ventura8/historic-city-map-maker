import type { Locator, Page } from '@playwright/test';

/** A file a test drops: its name, its type and its bytes. */
export interface DroppedFile {
    readonly name: string;
    readonly mimeType: string;
    readonly bytes: Buffer;
}

/**
 * Drags `files` over `target` and drops them there, as a person dragging files from the desktop does (dragover, then drop,
 * with one DataTransfer). No files drops only a line of text, as dragging a selection does.
 */
export async function dropFiles(page: Page, target: Locator, files: readonly DroppedFile[]): Promise<void> {
    const payload = files.map((file) => ({ name: file.name, type: file.mimeType, base64: file.bytes.toString('base64') }));
    const transfer = await page.evaluateHandle((dropped) => {
        const data = new DataTransfer();
        if (dropped.length === 0) {
            data.setData('text/plain', 'not a file');
        }
        for (const file of dropped) {
            const bytes = Uint8Array.from(atob(file.base64), (char) => char.charCodeAt(0));
            data.items.add(new File([bytes], file.name, { type: file.type }));
        }
        return data;
    }, payload);
    await target.dispatchEvent('dragover', { dataTransfer: transfer });
    await target.dispatchEvent('drop', { dataTransfer: transfer });
}
