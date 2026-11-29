import type { AdminImageryKey } from './ro.js';

export const el: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': 'Ανάλυση εδάφους: {mpp} m/px · {width} × {height} px · Δυνατή μεγέθυνση: {zoom}',
    'adminContent.imagery.resolutionMissing': 'Η ανάλυση εδάφους δεν έχει μετρηθεί.',
    'adminContent.imagery.resolutionWarning':
        'Η μέγιστη μεγέθυνση κρύβει λεπτομέρειες. Δημοσιεύστε ξανά την εικόνα με μεγαλύτερη μεγέθυνση.',
    'adminContent.imagery.resolutionFix': 'Αντικατάσταση εικόνας επιπέδου',
    'adminContent.imagery.keepMapPicture': 'Διατήρηση ως εικόνα χάρτη',
    'adminContent.imagery.pictureSaved': 'Η εικόνα του χάρτη αποθηκεύτηκε. Ελέγξτε τα στοιχεία της στις Φωτογραφίες.',
};
