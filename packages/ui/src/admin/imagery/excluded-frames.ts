import { sceneExclusion } from '@hcm/shared';
import { html, type TemplateResult } from 'lit';

import { contentText, noticeOf } from '../shell/text.js';
import type { ImageryContext } from './context.js';
import { when } from './when.js';

export function excludedRows(context: ImageryContext): TemplateResult {
    const rows = context.view.scenes.items.flatMap((scene) => {
        const reason = sceneExclusion(scene, scene.id);
        return reason === null
            ? []
            : [
                  html`<li>
                      ${scene.displayId} ·
                      ${noticeOf(context.locale, {
                          key: reason === 'coarse' ? 'apiError.imagery.frameCoarse' : 'apiError.imagery.frameCoverage',
                      })}
                  </li>`,
              ];
    });
    return when(
        rows.length > 0,
        () =>
            html`<details>
                <summary>${contentText(context.locale, 'adminContent.imagery.excluded')}</summary>
                <ul>
                    ${rows}
                </ul>
            </details>`,
    );
}
