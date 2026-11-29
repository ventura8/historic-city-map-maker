import type { AdminImageryKey } from './ro.js';

export const es: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': 'Resolución del terreno: {mpp} m/px · {width} × {height} px · Zoom admitido: {zoom}',
    'adminContent.imagery.resolutionMissing': 'Aún no se ha medido la resolución del terreno.',
    'adminContent.imagery.resolutionWarning': 'El zoom máximo oculta detalles. Vuelve a publicar la imagen con un zoom más alto.',
    'adminContent.imagery.resolutionFix': 'Reemplazar la imagen de la capa',
    'adminContent.imagery.keepMapPicture': 'Guardar como imagen de mapa',
    'adminContent.imagery.pictureSaved': 'Imagen del mapa guardada. Revisa sus datos en Fotos.',
};
