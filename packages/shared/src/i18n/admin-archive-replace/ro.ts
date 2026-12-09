/**
 * Romanian texts of Replace layers from files on a computer (`docs/research/M20-import-local.md` §23), in the admin's lazy
 * `hcm-local-replace` chunk only, out of `../admin-archive/` so that the `archive` chunk stays within its budget. The source of truth
 * for `AdminArchiveReplaceKey`; `en.ts` is typed against it. One entry per line (scripts/ci/check_i18n.py).
 */
export const ro = {
    'adminArchive.replace.title': 'Înlocuiește straturi din fișiere de pe un calculator',
    'adminArchive.replace.intro': 'Un rând pe strat: id, Tab, calea completă (a.zip:Dosar/), Tab, numele unui calculator sau nimic.',
    'adminArchive.replace.computer': 'Calculator pentru rândurile fără nume de calculator',
    'adminArchive.replace.anyComputer': 'Orice calculator al hărții',
    'adminArchive.replace.disconnected': '{computer} s-a deconectat. Alege alt calculator.',
    'adminArchive.replace.label': 'Straturi și fișiere, câte unul pe rând',
    'adminArchive.replace.queue': 'Pune în coadă',
    'adminArchive.replace.remove': 'Elimină',
    'adminArchive.replace.removeLabel': 'Elimină înlocuirea pentru {layer}',
    'adminArchive.replace.queued': '{count} în coadă: calculatoarele le citesc pe rând.',
    'adminArchive.replace.badLines': 'Rândurile {lines} nu sunt „id strat, Tab, cale completă”. Corectează; nimic în coadă.',
    'adminArchive.replace.tooMany': '{count} rânduri, peste 50: pune 50, restul după ce se termină câteva.',
    'adminArchive.replace.empty': 'Nimic de pus în coadă: lipește întâi un rând pe strat.',
    'adminArchive.replace.none': 'Nicio înlocuire în coadă încă.',
    'adminArchive.replace.state.queuedAny': 'Așteaptă un calculator al hărții',
    'adminArchive.replace.state.queued': 'Așteaptă calculatorul {computer}',
    'adminArchive.replace.state.reading': 'Se citește pe calculator',
    'adminArchive.replace.state.scanned': 'Citit: se face versiunea nouă',
    'adminArchive.replace.state.waiting': 'Versiune nouă care așteaptă aprobarea ta: deschide-o',
    'adminArchive.replace.state.failed': 'Neînlocuit: {why}',
    'adminArchive.replace.why.pathParent': 'calea urcă un dosar („..”). Scrie-o fără „..”, apoi pune-o iar în coadă.',
    'adminArchive.replace.why.pathRelative': 'calea nu e completă. Scrie-o de la „/”, apoi pune-o iar în coadă.',
    'adminArchive.replace.why.outsideFolders': 'fișierul nu e în Descărcări pe calculator. Mută-l acolo și pune noua cale în coadă.',
    'adminArchive.replace.why.notAFile': 'calea e un dosar sau un fișier special. Numește chiar imaginea sau zip-ul.',
    'adminArchive.replace.why.missing': 'nu e niciun fișier la acea cale. Verifică numele și calculatorul, apoi reia.',
    'adminArchive.replace.why.sheetConflict': 'o foaie nouă are calea altei foi originale. Pune în zip doar foile lipsă și reîncearcă.',
    'adminArchive.replace.why.originalsMissing':
        'o foaie inițială a fost mutată. Pune-o la loc pe calculatorul care a importat-o, apoi reîncearcă.',
    'adminArchive.replace.why.unreadable': 'calculatorul nu a putut citi fișierul (fără drept sau zip stricat). Verifică-l.',
    'adminArchive.replace.why.wrongType': 'nu e imagine JPEG, TIFF, PNG sau zip, orice ar spune numele. Salvează-l așa.',
    'adminArchive.replace.why.zipEntry': 'zip-ul nu are nimic la locul de după „:”. Verifică acea parte, apoi reia.',
    'adminArchive.replace.why.scanFailed': 'imaginea nu a putut fi citită. Deschide Procesări, apoi calculatorul, să vezi de ce.',
    'adminArchive.replace.why.noSeries': 'fișierul nu are nicio hartă de importat. Verifică dacă e cel potrivit.',
    'adminArchive.replace.why.severalSeries': 'fișierul are mai multe hărți. Importă-l mai sus și alege-o pe cea a stratului.',
    'adminArchive.replace.why.layerMissing': 'stratul a fost șters între timp. Nu s-a importat nimic.',
    'adminArchive.replace.why.layerBusy': 'stratul are altă versiune. Aprob-o sau șterge-o, apoi reia.',
    'adminArchive.replace.why.importRefused': 'importul a fost refuzat, ca atunci când cheltuielile sunt oprite. Vezi Procesări.',
} as const;

export type AdminArchiveReplaceKey = keyof typeof ro;
