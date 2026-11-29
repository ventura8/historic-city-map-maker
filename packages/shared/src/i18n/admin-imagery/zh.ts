import type { AdminImageryKey } from './ro.js';

export const zh: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': '地面分辨率: {mpp} m/px · {width} × {height} px · 支持的缩放级别: {zoom}',
    'adminContent.imagery.resolutionMissing': '尚未测量地面分辨率。',
    'adminContent.imagery.resolutionWarning': '最大缩放级别过低，无法显示部分细节。请提高缩放级别并重新发布图像。',
    'adminContent.imagery.resolutionFix': '替换图层图像',
    'adminContent.imagery.keepMapPicture': '保存为地图图片',
    'adminContent.imagery.pictureSaved': '地图图片已保存。请在“照片”中核对详细信息。',
};
