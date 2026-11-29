import type { AdminImageryKey } from './ro.js';

export const bg: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution':
        'Наземна разделителна способност: {mpp} m/px · {width} × {height} px · Поддържано увеличение: {zoom}',
    'adminContent.imagery.resolutionMissing': 'Наземната разделителна способност все още не е измерена.',
    'adminContent.imagery.resolutionWarning':
        'Максималното увеличение скрива детайли. Публикувайте изображението отново с по-голямо увеличение.',
    'adminContent.imagery.resolutionFix': 'Замяна на изображението на слоя',
    'adminContent.imagery.keepMapPicture': 'Запазване като изображение на карта',
    'adminContent.imagery.pictureSaved': 'Изображението на картата е запазено. Проверете данните в „Снимки“.',
};
