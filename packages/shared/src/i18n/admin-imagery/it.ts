import type { AdminImageryKey } from './ro.js';

export const it: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': 'Risoluzione al suolo: {mpp} m/px · {width} × {height} px · Zoom supportato: {zoom}',
    'adminContent.imagery.resolutionMissing': 'La risoluzione al suolo non è stata misurata.',
    'adminContent.imagery.resolutionWarning': 'Lo zoom massimo nasconde alcuni dettagli. Ripubblica l’immagine con uno zoom maggiore.',
    'adminContent.imagery.resolutionFix': 'Sostituisci l’immagine del livello',
    'adminContent.imagery.keepMapPicture': 'Conserva come immagine della mappa',
    'adminContent.imagery.pictureSaved': 'Immagine della mappa salvata. Controlla i dettagli in Foto.',
};
