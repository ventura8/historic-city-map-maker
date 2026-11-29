import type { AdminImageryKey } from './ro.js';

export const ko: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': '지상 해상도: {mpp} m/px · {width} × {height} px · 지원 확대 수준: {zoom}',
    'adminContent.imagery.resolutionMissing': '지상 해상도를 아직 측정하지 않았습니다.',
    'adminContent.imagery.resolutionWarning':
        '최대 확대 수준이 낮아 세부 정보가 보이지 않습니다. 확대 수준을 높여 이미지를 다시 게시하세요.',
    'adminContent.imagery.resolutionFix': '레이어 이미지 교체',
    'adminContent.imagery.keepMapPicture': '지도 이미지로 보관',
    'adminContent.imagery.pictureSaved': '지도 이미지를 저장했습니다. 사진에서 세부 정보를 확인하세요.',
};
