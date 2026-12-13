// Rowtine — garde d'exclusion mutuelle import↔synchro MD. Symétrique à
// `isAutoBackupRunning` (backup-service.js) : le retour au premier plan après
// le sélecteur de fichiers système (App.vue, `resume`) ne doit pas relancer un
// balayage complet de `Patrons/`/`Projets/` pile au moment où un import
// démarre — sur un appareil lent, ce balayage peut prendre plusieurs minutes
// et masque toute progression d'import à l'écran (repro nexus7_2026-08-25).
//
// Portée volontairement large : posée/levée par le cycle de vie de l'écran
// d'import (LocalPdfImportView), pas par chaque opération d'écriture — une
// synchro déjà en cours AVANT l'ouverture de cet écran n'est pas interrompue
// (cf. `isSyncRunning`/`whenSyncIdle`, pas le sujet de cette garde).
//
// COMPTEUR, pas booléen (import multiple, lot 1.5.2) : deux détenteurs peuvent se chevaucher.
// Un lot arrêté laisse son analyse en cours finir en arrière-plan (le moteur n'est pas
// annulable) et ne lève sa garde qu'à ce moment ; si l'écran d'import unique s'ouvre entre-temps
// et pose la sienne, la levée tardive du lot ne doit pas lever celle de l'écran. Chaque
// `beginImport` a son `endImport` ; le compteur ne descend jamais sous zéro.
let holders = 0

export function isImportRunning() {
  return holders > 0
}

export function beginImport() {
  holders++
}

export function endImport() {
  holders = Math.max(0, holders - 1)
}
