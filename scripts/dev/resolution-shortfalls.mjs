/** node scripts/dev/resolution-shortfalls.mjs < city-snapshot.json (Node 24). */
import { readFileSync } from 'node:fs';
import process from 'node:process';

import { maxzoomShortfall, rasterMaxZoom } from '../../packages/shared/src/native-resolution.ts';

const { layers, versions } = JSON.parse(readFileSync(0, 'utf8'));
for (const layer of layers) {
    const version = versions[layer.currentVersion];
    if (version?.nativeResolution === undefined) {
        continue;
    }
    const supported = rasterMaxZoom(version.nativeResolution.crsMetresPerPixel);
    if (maxzoomShortfall(layer.maxzoom, supported)) {
        process.stdout.write(`${layer.id}\t${layer.currentVersion}\t${layer.maxzoom}\t${supported}\n`);
    }
}
