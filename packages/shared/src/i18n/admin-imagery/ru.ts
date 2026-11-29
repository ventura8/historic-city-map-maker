import type { AdminImageryKey } from './ro.js';

export const ru: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': 'Разрешение на местности: {mpp} m/px · {width} × {height} px · Доступный масштаб: {zoom}',
    'adminContent.imagery.resolutionMissing': 'Разрешение на местности ещё не измерено.',
    'adminContent.imagery.resolutionWarning': 'Предельный масштаб скрывает детали. Опубликуйте изображение заново с большим масштабом.',
    'adminContent.imagery.resolutionFix': 'Заменить изображение слоя',
    'adminContent.imagery.keepMapPicture': 'Сохранить как изображение карты',
    'adminContent.imagery.pictureSaved': 'Изображение карты сохранено. Проверьте сведения в разделе «Фотографии».',
};
