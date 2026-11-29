import type { AdminImageryKey } from './ro.js';

export const tr: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': 'Yer çözünürlüğü: {mpp} m/px · {width} × {height} px · Desteklenen yakınlaştırma: {zoom}',
    'adminContent.imagery.resolutionMissing': 'Yer çözünürlüğü henüz ölçülmedi.',
    'adminContent.imagery.resolutionWarning':
        'En yüksek yakınlaştırma düzeyi ayrıntıları gizliyor. Görüntüyü daha yüksek bir düzeyle yeniden yayımlayın.',
    'adminContent.imagery.resolutionFix': 'Katman görüntüsünü değiştir',
    'adminContent.imagery.keepMapPicture': 'Harita resmi olarak sakla',
    'adminContent.imagery.pictureSaved': 'Harita resmi kaydedildi. Ayrıntıları Fotoğraflar bölümünde inceleyin.',
};
