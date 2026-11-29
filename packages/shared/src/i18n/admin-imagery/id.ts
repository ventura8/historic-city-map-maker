import type { AdminImageryKey } from './ro.js';

export const id: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': 'Resolusi permukaan: {mpp} m/px · {width} × {height} px · Tingkat perbesaran: {zoom}',
    'adminContent.imagery.resolutionMissing': 'Resolusi permukaan belum diukur.',
    'adminContent.imagery.resolutionWarning':
        'Batas perbesaran menyembunyikan detail. Terbitkan kembali gambar dengan perbesaran lebih tinggi.',
    'adminContent.imagery.resolutionFix': 'Ganti gambar lapisan',
    'adminContent.imagery.keepMapPicture': 'Simpan sebagai gambar peta',
    'adminContent.imagery.pictureSaved': 'Gambar peta tersimpan. Periksa rinciannya di Foto.',
};
