import type { AdminImageryKey } from './ro.js';

export const nl: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': 'Grondresolutie: {mpp} m/px · {width} × {height} px · Mogelijk zoomniveau: {zoom}',
    'adminContent.imagery.resolutionMissing': 'De grondresolutie is nog niet gemeten.',
    'adminContent.imagery.resolutionWarning':
        'Het maximale zoomniveau verbergt details. Publiceer de afbeelding opnieuw met een hoger zoomniveau.',
    'adminContent.imagery.resolutionFix': 'Laagafbeelding vervangen',
    'adminContent.imagery.keepMapPicture': 'Bewaren als kaartafbeelding',
    'adminContent.imagery.pictureSaved': 'Kaartafbeelding opgeslagen. Controleer de gegevens bij Foto’s.',
};
