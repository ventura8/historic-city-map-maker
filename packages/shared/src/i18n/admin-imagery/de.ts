import type { AdminImageryKey } from './ro.js';

export const de: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': 'Bodenauflösung: {mpp} m/px · {width} × {height} px · Mögliche Zoomstufe: {zoom}',
    'adminContent.imagery.resolutionMissing': 'Die Bodenauflösung wurde noch nicht gemessen.',
    'adminContent.imagery.resolutionWarning':
        'Die höchste Zoomstufe verdeckt Details. Veröffentlichen Sie das Bild mit einer höheren Zoomstufe erneut.',
    'adminContent.imagery.resolutionFix': 'Ebenenbild ersetzen',
    'adminContent.imagery.keepMapPicture': 'Als Kartenbild behalten',
    'adminContent.imagery.pictureSaved': 'Kartenbild gespeichert. Prüfe die Angaben unter Fotos.',
};
