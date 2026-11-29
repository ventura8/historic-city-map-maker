import type { AdminImageryKey } from './ro.js';

export const fa: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': 'تفکیک‌پذیری زمینی: {mpp} m/px · {width} × {height} px · بزرگ‌نمایی قابل پشتیبانی: {zoom}',
    'adminContent.imagery.resolutionMissing': 'تفکیک‌پذیری زمینی هنوز اندازه‌گیری نشده است.',
    'adminContent.imagery.resolutionWarning': 'سقف بزرگ‌نمایی جزئیات را پنهان می‌کند. تصویر را با بزرگ‌نمایی بیشتر دوباره منتشر کنید.',
    'adminContent.imagery.resolutionFix': 'جایگزینی تصویر لایه',
    'adminContent.imagery.keepMapPicture': 'ذخیره به‌عنوان تصویر نقشه',
    'adminContent.imagery.pictureSaved': 'تصویر نقشه ذخیره شد. مشخصات آن را در بخش عکس‌ها بررسی کنید.',
};
