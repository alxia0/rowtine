// FILE D'ATTENTE DE L'IMPORT MULTIPLE DE PATRONS PDF (lot 1.5.2, intent du 2026-11-19).
//
// Module PUR : le moteur d'analyse (parsePdfLocally), l'enregistrement en base, la reconnaissance
// du type de fichier et la garde import↔synchro sont INJECTÉS. La vue (PdfBatchImportView.vue)
// ne fait que les brancher et afficher ; tout ce qui décide (ordre, un seul fichier à la fois,
// plafond, sort de chaque fichier, libération de la garde) vit ici et se teste sans PDF.
//
// Règles (rulings du contrôleur) :
// - les fichiers passent UN À LA FOIS dans le moteur, dans l'ordre choisi : l'analyse est lourde
//   sur un appareil lent, et deux analyses se disputeraient le pont natif ;
// - un fichier refusé (scanné, pas un patron, recueil) ou mis en pause (colonnes) est sauté et
//   noté ; un échec inattendu aussi ; la file continue toujours ;
// - chaque fichier réussi est enregistré comme après un import unique (même patron, mêmes
//   avertissements, même drapeau de qualité faible) ;
// - au plus MAX_BATCH_FILES fichiers : les suivants sont notés « non traités » ;
// - la garde d'import reste posée pendant TOUT le lot et se lève à la sortie, même sur erreur.
import { isSingleSize } from '@/utils/reader'

export const MAX_BATCH_FILES = 5

// Sort d'un fichier dans le bilan. Les vues et les tests lisent CES constantes, jamais un littéral.
export const BATCH_STATUS = Object.freeze({
  IMPORTED: 'imported',
  REJECTED: 'rejected',
  PAUSED: 'paused',
  FAILED: 'failed',
  NOT_PROCESSED: 'notProcessed',
})

// Raisons propres au lot. Les raisons de refus du moteur (`rejected.reason` : 'scanned',
// 'notPattern', 'multiPattern', cf. pdf-import/reject.js) et de pause (`blocking.reasons` :
// 'columns', cf. pdf-import/blocking.js) passent telles quelles.
export const BATCH_REASON = Object.freeze({
  // Archive (.rowtine / .zip) glissée dans un lot de PDF : elle s'importe seule, par sa porte.
  NOT_PDF: 'notPdf',
  CANCELLED: 'cancelled',
  OVER_LIMIT: 'overLimit',
})

// Patron à enregistrer, tiré d'un résultat de parsePdfLocally. PARTAGÉ avec l'import unique
// (LocalPdfImportView.currentPattern) : les deux voies enregistrent exactement le même objet.
// Le reader assemblé est pris tel quel (le re-normaliser recalculerait les ids de section).
export function patternFromResult(out) {
  const reader = out.reader
  return { ...out.pattern, reader, sizes: isSingleSize(reader.sizeLabels) ? [] : reader.sizeLabels }
}

// Qualité faible = confidence.global < 50 (même seuil que l'import unique).
export function isLowConfidence(out) {
  return (out?.confidence?.global ?? 100) < 50
}

export function capBatch(files) {
  const list = Array.from(files || [])
  return { kept: list.slice(0, MAX_BATCH_FILES), dropped: list.slice(MAX_BATCH_FILES) }
}

function fileName(file) {
  return String(file?.name || '')
}

// Un fichier, de la reconnaissance à l'enregistrement. Ne lève jamais : un échec devient FAILED.
async function processOne(file, { analyze, save, sniff, isCancelled }) {
  const name = fileName(file)
  const cancelled = () => ({ fileName: name, status: BATCH_STATUS.NOT_PROCESSED, reason: BATCH_REASON.CANCELLED })
  try {
    let kind = 'pdf'
    if (sniff) {
      try {
        kind = await sniff(file)
      } catch {
        kind = 'pdf' // illisible : la voie PDF portera l'erreur, comme l'import unique
      }
    }
    if (kind === 'zip') return { fileName: name, status: BATCH_STATUS.REJECTED, reason: BATCH_REASON.NOT_PDF }
    const out = await analyze(file)
    // Arrêt demandé pendant l'analyse : comme l'import unique, le résultat tardif est ignoré.
    if (isCancelled()) return cancelled()
    if (out?.rejected) return { fileName: name, status: BATCH_STATUS.REJECTED, reason: out.rejected.reason }
    // Recueil signalé en pause (si le moteur ne le refuse pas, cf. MULTI_PATTERN_REJECTS) : même
    // sort qu'un recueil refusé, « à importer seul, pour en choisir les pages ».
    const multi = 'multiPattern' // code du moteur (cf. blocking.js), posé par variable comme reject.js
    if (out?.blocking?.reasons?.includes(multi)) {
      return { fileName: name, status: BATCH_STATUS.REJECTED, reason: multi }
    }
    if (out?.blocking?.blocked) {
      return { fileName: name, status: BATCH_STATUS.PAUSED, reason: out.blocking.reasons?.[0] || 'columns' }
    }
    const pattern = patternFromResult(out)
    const warnings = Array.isArray(out.warnings) ? out.warnings : []
    const patternId = await save(pattern, warnings, isLowConfidence(out))
    return {
      fileName: name,
      status: BATCH_STATUS.IMPORTED,
      reason: null,
      patternId,
      patternName: pattern.name || '',
      warnCount: warnings.length,
    }
  } catch (err) {
    return { fileName: name, status: BATCH_STATUS.FAILED, reason: null, error: err?.message || String(err) }
  }
}

// Lance la file. `deps` :
//   analyze(file) → résultat de parsePdfLocally ; save(pattern, warnings, low) → id en base ;
//   sniff(file) → 'pdf' | 'zip' | 'unknown' (facultatif) ; waitIdle() → attend la fin d'une
//   synchro déjà en cours (facultatif) ; beginGuard / endGuard (garde import↔synchro) ;
//   isCancelled() → true quand l'arrêt est demandé ; onStart(index, total, file) avant chaque
//   fichier ; onItem(item, index) après chacun.
// Rend { items, dropped } : un item par fichier choisi, dans l'ordre (les fichiers au-delà du
// plafond en dernier), et le nombre de fichiers laissés au-delà du plafond.
export async function runImportQueue(files, deps) {
  const { analyze, save, sniff, waitIdle, beginGuard, endGuard, onStart, onItem } = deps
  const isCancelled = deps.isCancelled || (() => false)
  const { kept, dropped } = capBatch(files)
  const items = []
  const push = (item) => {
    items.push(item)
    onItem?.(item, items.length - 1)
  }
  beginGuard?.()
  try {
    if (waitIdle) await waitIdle()
    for (let i = 0; i < kept.length; i++) {
      const file = kept[i]
      if (isCancelled()) {
        push({ fileName: fileName(file), status: BATCH_STATUS.NOT_PROCESSED, reason: BATCH_REASON.CANCELLED })
        continue
      }
      onStart?.(i, kept.length, file)
      // `await` DANS la boucle, jamais de Promise.all : un seul fichier dans le moteur à la fois.
      push(await processOne(file, { analyze, save, sniff, isCancelled }))
    }
    for (const file of dropped) {
      push({ fileName: fileName(file), status: BATCH_STATUS.NOT_PROCESSED, reason: BATCH_REASON.OVER_LIMIT })
    }
  } finally {
    endGuard?.()
  }
  return { items, dropped: dropped.length }
}
