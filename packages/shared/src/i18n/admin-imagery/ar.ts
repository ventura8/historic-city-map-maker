import type { AdminImageryKey } from './ro.js';

export const ar: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': 'الدقة الأرضية: {mpp} m/px · {width} × {height} px · مستوى التكبير المتاح: {zoom}',
    'adminContent.imagery.resolutionMissing': 'لم تُقَس الدقة الأرضية بعد.',
    'adminContent.imagery.resolutionWarning': 'يخفي حد التكبير تفاصيل الصورة. أعد نشر الصورة بمستوى تكبير أعلى.',
    'adminContent.imagery.resolutionFix': 'استبدال صورة الطبقة',
    'adminContent.imagery.keepMapPicture': 'الاحتفاظ بها كصورة خريطة',
    'adminContent.imagery.pictureSaved': 'حُفظت صورة الخريطة. راجع تفاصيلها في قسم الصور.',
};
