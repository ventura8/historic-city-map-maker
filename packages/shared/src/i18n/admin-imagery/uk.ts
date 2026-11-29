import type { AdminImageryKey } from './ro.js';

export const uk: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': 'Наземна роздільність: {mpp} m/px · {width} × {height} px · Доступний масштаб: {zoom}',
    'adminContent.imagery.resolutionMissing': 'Наземну роздільність ще не виміряно.',
    'adminContent.imagery.resolutionWarning': 'Граничний масштаб приховує деталі. Опублікуйте зображення знову з більшим масштабом.',
    'adminContent.imagery.resolutionFix': 'Замінити зображення шару',
    'adminContent.imagery.keepMapPicture': 'Зберегти як зображення мапи',
    'adminContent.imagery.pictureSaved': 'Зображення мапи збережено. Перевірте відомості в розділі «Фотографії».',
};
