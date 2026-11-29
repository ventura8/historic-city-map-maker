import type { AdminImageryKey } from './ro.js';

export const pt: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': 'Resolução no solo: {mpp} m/px · {width} × {height} px · Zoom suportado: {zoom}',
    'adminContent.imagery.resolutionMissing': 'A resolução no solo ainda não foi medida.',
    'adminContent.imagery.resolutionWarning': 'O zoom máximo oculta detalhes. Publique novamente a imagem com um zoom maior.',
    'adminContent.imagery.resolutionFix': 'Substituir a imagem da camada',
    'adminContent.imagery.keepMapPicture': 'Guardar como imagem do mapa',
    'adminContent.imagery.pictureSaved': 'Imagem do mapa guardada. Reveja os detalhes em Fotografias.',
};
