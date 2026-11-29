import type { AdminImageryKey } from './ro.js';

export const hu: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': 'Terepi felbontás: {mpp} m/px · {width} × {height} px · Elérhető nagyítás: {zoom}',
    'adminContent.imagery.resolutionMissing': 'A terepi felbontást még nem mérték meg.',
    'adminContent.imagery.resolutionWarning': 'A nagyítás felső határa részleteket takar el. Tegye közzé újra a képet nagyobb nagyítással.',
    'adminContent.imagery.resolutionFix': 'Rétegkép cseréje',
    'adminContent.imagery.keepMapPicture': 'Megőrzés térképképként',
    'adminContent.imagery.pictureSaved': 'A térképkép mentve. Ellenőrizze az adatait a Fényképek között.',
};
