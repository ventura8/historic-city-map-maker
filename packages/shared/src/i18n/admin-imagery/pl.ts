import type { AdminImageryKey } from './ro.js';

export const pl: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': 'Rozdzielczość terenowa: {mpp} m/px · {width} × {height} px · Obsługiwane powiększenie: {zoom}',
    'adminContent.imagery.resolutionMissing': 'Nie zmierzono rozdzielczości terenowej.',
    'adminContent.imagery.resolutionWarning':
        'Maksymalne powiększenie ukrywa szczegóły. Opublikuj obraz ponownie z większym powiększeniem.',
    'adminContent.imagery.resolutionFix': 'Zastąp obraz warstwy',
    'adminContent.imagery.keepMapPicture': 'Zachowaj jako obraz mapy',
    'adminContent.imagery.pictureSaved': 'Zapisano obraz mapy. Sprawdź szczegóły w sekcji Zdjęcia.',
};
