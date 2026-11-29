import type { AdminImageryKey } from './ro.js';

export const bn: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': 'ভূমির রেজোলিউশন: {mpp} m/px · {width} × {height} px · সমর্থিত জুম: {zoom}',
    'adminContent.imagery.resolutionMissing': 'ভূমির রেজোলিউশন এখনও মাপা হয়নি।',
    'adminContent.imagery.resolutionWarning': 'সর্বোচ্চ জুম কম থাকায় সূক্ষ্ম অংশ দেখা যায় না। জুম বাড়িয়ে ছবিটি আবার প্রকাশ করুন।',
    'adminContent.imagery.resolutionFix': 'স্তরের ছবি বদলান',
    'adminContent.imagery.keepMapPicture': 'মানচিত্রের ছবি হিসেবে রাখুন',
    'adminContent.imagery.pictureSaved': 'মানচিত্রের ছবি সংরক্ষিত হয়েছে। ছবি বিভাগে এর তথ্য যাচাই করুন।',
};
