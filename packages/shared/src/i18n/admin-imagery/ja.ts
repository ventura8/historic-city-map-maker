import type { AdminImageryKey } from './ro.js';

export const ja: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': '地上解像度: {mpp} m/px · {width} × {height} px · 対応ズームレベル: {zoom}',
    'adminContent.imagery.resolutionMissing': '地上解像度は未測定です。',
    'adminContent.imagery.resolutionWarning': '最大ズームが低いため細部が見えません。ズームレベルを上げて画像を再公開してください。',
    'adminContent.imagery.resolutionFix': 'レイヤー画像を置き換える',
    'adminContent.imagery.keepMapPicture': '地図画像として保存',
    'adminContent.imagery.pictureSaved': '地図画像を保存しました。「写真」で詳細を確認してください。',
};
