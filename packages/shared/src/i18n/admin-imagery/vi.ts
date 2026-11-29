import type { AdminImageryKey } from './ro.js';

export const vi: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': 'Độ phân giải mặt đất: {mpp} m/px · {width} × {height} px · Mức thu phóng hỗ trợ: {zoom}',
    'adminContent.imagery.resolutionMissing': 'Chưa đo độ phân giải mặt đất.',
    'adminContent.imagery.resolutionWarning': 'Mức phóng to tối đa làm mất chi tiết. Hãy xuất bản lại ảnh với mức phóng to cao hơn.',
    'adminContent.imagery.resolutionFix': 'Thay ảnh của lớp',
    'adminContent.imagery.keepMapPicture': 'Lưu dưới dạng ảnh bản đồ',
    'adminContent.imagery.pictureSaved': 'Đã lưu ảnh bản đồ. Hãy kiểm tra thông tin trong mục Ảnh.',
};
