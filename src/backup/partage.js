// Rowtine — enregistrer sur le téléphone le badge et les photos d'un projet (intent du
// 29/11/2026). Les images partent dans `Partage/`, à la racine du dossier de sauvegarde :
// le seul dossier de Rowtine que la galerie du téléphone voit (cf. gallery-visibility.js).
// Elles y restent, et se partagent de là sans repasser par l'appli.
//
// Ce dossier N'EST PAS une donnée de la sauvegarde :
// - aucun ménage ne le touche (`reconcile` et `reconcileGalleryPhotos`, orchestrator.js, ne
//   lisent que `Projets`, `Patrons`, `Laines`, `Outils`) ;
// - la restauration ne le lit pas, et il ne fait reconnaître aucun dossier comme une
//   sauvegarde (`hasBackup`, restore.js ; `PROBES` et `decideBase`, folder-base.js).
// Des tests le prouvent (partage.spec.js).
//
// Noms (décisions du contrôleur, 30/11) : `badge-<slug du projet>.<ext>` (un badge
// réenregistré remplace le précédent) et `<slug du projet>-photo-<hash8 du contenu>.<ext>`.
// Le nom d'une photo vient de son CONTENU, pas de son rang : la même image retombe sur le
// même nom (pas de doublon sans fin), une image différente n'écrase jamais l'autre. Un nom
// au rang écrasait la seule copie d'une photo supprimée de l'appli dès que la suivante
// prenait sa place, ou celle d'un autre projet du même nom. Pas de sous-dossier par projet. L'extension suit le type réel de l'image (une photo PNG reste un
// .png) : des octets PNG sous un nom en .jpg tromperaient la galerie.
import { slugify, parseDataUrl, hash8 } from './naming'
import { hideBackupPhotosFromGallery } from './gallery-visibility'

export const PARTAGE_DIR = 'Partage'

function extOf(dataUrl) {
  const parsed = parseDataUrl(dataUrl)
  if (!parsed) throw new Error('image illisible (data URL base64 attendue)')
  return parsed.ext
}

export function partageBadgeName(projectName, dataUrl) {
  return `badge-${slugify(projectName)}.${extOf(dataUrl)}`
}

// Même empreinte que les photos de la sauvegarde (`photoFileName`, naming.js) : hash8 des
// octets en base64.
export function partagePhotoName(projectName, dataUrl) {
  const parsed = parseDataUrl(dataUrl)
  if (!parsed) throw new Error('image illisible (data URL base64 attendue)')
  return `${slugify(projectName)}-photo-${hash8(parsed.base64)}.${parsed.ext}`
}

// Écrit `items` ({ name, dataUrl }) dans `Partage/`, UN PAR UN (jamais en parallèle : le pont
// natif écrit par tranches et deux écritures simultanées se partageraient sa mémoire). La
// migration des marqueurs passe D'ABORD : un enregistrement ne doit jamais atterrir sous le
// `.nomedia` de la racine d'une installation 1.5.1. Si elle échoue, rien n'est écrit.
// `onProgress({ done, total })` est appelé après chaque image.
export async function writeToPartage(storage, items, { onProgress } = {}) {
  const total = items.length
  // Contrôle AVANT toute écriture : une image illisible au milieu d'une sélection ne doit
  // pas laisser une moitié enregistrée sans le dire.
  const prepared = items.map(({ name, dataUrl }) => {
    const parsed = parseDataUrl(dataUrl)
    if (!parsed) throw new Error(`image illisible : ${name}`)
    return { path: `${PARTAGE_DIR}/${name}`, base64: parsed.base64 }
  })
  await hideBackupPhotosFromGallery(storage)
  await storage.mkdir(PARTAGE_DIR)
  let done = 0
  for (const { path, base64 } of prepared) {
    await storage.writeFile(path, base64, { encoding: 'base64' })
    done++
    onProgress?.({ done, total })
  }
  return { written: done }
}
