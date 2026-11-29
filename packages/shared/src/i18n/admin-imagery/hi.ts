import type { AdminImageryKey } from './ro.js';

export const hi: Readonly<Partial<Record<AdminImageryKey, string>>> = {
    'adminContent.imagery.resolution': 'ज़मीनी विभेदन: {mpp} m/px · {width} × {height} px · समर्थित ज़ूम: {zoom}',
    'adminContent.imagery.resolutionMissing': 'ज़मीनी विभेदन अभी मापा नहीं गया है।',
    'adminContent.imagery.resolutionWarning': 'अधिकतम ज़ूम कम होने से बारीकियाँ छिप जाती हैं। ज़ूम बढ़ाकर चित्र फिर से प्रकाशित करें।',
    'adminContent.imagery.resolutionFix': 'परत का चित्र बदलें',
    'adminContent.imagery.keepMapPicture': 'नक्शे के चित्र के रूप में सहेजें',
    'adminContent.imagery.pictureSaved': 'नक्शे का चित्र सहेज लिया गया है। फ़ोटो में उसका विवरण देखें।',
};
