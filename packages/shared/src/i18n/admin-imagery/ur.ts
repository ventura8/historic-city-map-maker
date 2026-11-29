import type { AdminImageryKey } from './ro.js';

export const ur: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': 'زمینی ریزولیوشن: {mpp} m/px · {width} × {height} px · دستیاب زوم: {zoom}',
    'adminContent.imagery.resolutionMissing': 'زمینی ریزولیوشن ابھی نہیں ناپی گئی۔',
    'adminContent.imagery.resolutionWarning':
        'زیادہ سے زیادہ زوم کم ہونے سے تفصیل چھپ جاتی ہے۔ تصویر کو زیادہ زوم کے ساتھ دوبارہ شائع کریں۔',
    'adminContent.imagery.resolutionFix': 'تہہ کی تصویر بدلیں',
    'adminContent.imagery.keepMapPicture': 'نقشے کی تصویر کے طور پر محفوظ کریں',
    'adminContent.imagery.pictureSaved': 'نقشے کی تصویر محفوظ ہو گئی۔ تصاویر میں اس کی تفصیلات دیکھیں۔',
};
