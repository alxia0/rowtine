// Rowtine — ce que la galerie du téléphone voit du dossier de sauvegarde.
//
// Version 1.5.1 : un `.nomedia` à la RACINE cachait tout le dossier à la galerie (intent du
// 24/11). Version 1.5.2 (intent du 29/11, « badge et photos vers Partage ») : la racine doit
// rester visible pour que `Partage/` le soit, donc le marqueur descend dans chaque dossier qui
// porte des photos de la sauvegarde. Un `.nomedia` cache aussi les sous-dossiers : un seul par
// dossier de premier niveau suffit (`Projets/<slug> [id]/` reste caché par `Projets/.nomedia`).
//
//   Rowtine/                 (plus de .nomedia ici)
//   ├── Projets/.nomedia
//   ├── Patrons/.nomedia
//   ├── Laines/.nomedia
//   ├── Outils/.nomedia
//   └── Partage/             (visible : images enregistrées volontairement)
//
// ⚠️ ORDRE DE LA MIGRATION, imposé par l'intent : les marqueurs des sous-dossiers D'ABORD, le
// retrait de celui de la racine EN DERNIER. Dans l'autre ordre, une interruption entre les
// deux rendrait toutes les photos de la sauvegarde à la galerie.
//
// ⚠️ La migration NE CRÉE JAMAIS un dossier de données. Elle tourne aussi avant un
// enregistrement dans `Partage/`, qui peut précéder la toute première sauvegarde : créer
// `Projets` ou `Patrons` ferait alors croire à `hasBackup` (restore.js) qu'une sauvegarde
// existe, et la sauvegarde suivante ne poserait pas sa décision (backup-service.js,
// `folderWasEmpty`). Un dossier absent est marqué à sa création, par `backupAll`.
//
// Hors `stats.written` et `stats.removed` : ce ne sont pas des données, le compte montré à
// l'utilisatrice n'en dit rien (même règle que le `.nomedia` de la 1.5.1).
import { YARN_PHOTOS_DIR, TOOL_PHOTOS_DIR } from './serialize'

export const NOMEDIA = '.nomedia'

// Les quatre dossiers de premier niveau qui portent des photos de la sauvegarde.
export const MEDIA_DIRS = ['Projets', 'Patrons', YARN_PHOTOS_DIR, TOOL_PHOTOS_DIR]

// Préfixe des photos de laine d'avant le 21/08/2026, posées en vrac à la RACINE (cf.
// serialize.js, YARN_PHOTOS_DIR). La restauration les lit encore à la racine comme dans
// `Laines/` (restore.js, fusion par nom) ; une fois le `.nomedia` racine retiré, elles
// redeviendraient visibles dans la galerie. La migration les range donc dans `Laines/`.
const LEGACY_ROOT_YARN_PHOTO = 'laine-photo-'
const WRITE_RESIDUE = /\.(part|tmp)$/i

// Pose `<dir>/.nomedia` s'il manque. `writeFile` crée le dossier au besoin : réservé aux
// appelants qui VEULENT ce dossier (cf. en-tête).
export async function ensureNomedia(storage, dir) {
  const path = `${dir}/${NOMEDIA}`
  if (!(await storage.exists(path))) await storage.writeFile(path, '')
}

// Déplace UNE photo de laine de la racine vers `Laines/`, sans jamais perdre la source.
// Pas de `rename` : entre deux dossiers, le pont natif COPIE puis efface la source sans
// contrôler la copie (RowtineSafPlugin.rename, copie récursive) ; une copie tronquée
// passerait pour bonne, et la restauration préfère `Laines/` à la racine (restore.js, fusion
// par nom) : la seule bonne copie serait perdue. Ici, on relit et on COMPARE avant d'effacer :
// - destination déjà là et identique (même nom = même contenu, cf. serialize.js) : la source,
//   doublon, part ;
// - sinon : écriture (atomique côté natif, `.part` puis renommage, taille vérifiée), relecture,
//   comparaison, et la source ne part que si la copie est prouvée identique.
// Borné : une photo de laine pèse quelques centaines de Ko, et ce cas ne concerne que les
// sauvegardes d'avant le 21/08 (31 photos mesurées sur les deux appareils), une seule fois.
async function moveLegacyYarnPhoto(storage, name) {
  const dest = `${YARN_PHOTOS_DIR}/${name}`
  const data = await storage.readFile(name, { encoding: 'base64' })
  const already = (await storage.exists(dest)) && (await storage.readFile(dest, { encoding: 'base64' })) === data
  if (!already) {
    await storage.writeFile(dest, data, { encoding: 'base64' })
    if ((await storage.readFile(dest, { encoding: 'base64' })) !== data) {
      throw new Error(`copie non conforme : ${dest}`)
    }
  }
  await storage.remove(name)
}

// Migration de la 1.5.1 vers la 1.5.2, idempotente : appelée à chaque sauvegarde
// (`backupAll`) et avant tout enregistrement dans `Partage/` (partage.js). Sans `.nomedia` à
// la racine et avec les quatre marqueurs déjà posés, elle ne fait que des lectures.
// Rend `{ legacyFailed }` : les photos de laine restées à la racine faute d'avoir pu être
// déplacées (cf. étape 2).
export async function hideBackupPhotosFromGallery(storage) {
  // 1. Les marqueurs des dossiers qui existent déjà. Un échec ici est FATAL : retirer
  //    ensuite le marqueur de la racine rendrait toute la sauvegarde à la galerie.
  for (const dir of MEDIA_DIRS) {
    if (await storage.exists(dir)) await ensureNomedia(storage, dir)
  }

  // 2. Les photos de laine restées à la racine (sauvegardes d'avant le 21/08) rejoignent
  //    `Laines/`, marqué AVANT de recevoir la première (fatal s'il ne peut l'être, même
  //    raison qu'en 1). Chaque déplacement est en revanche AU MIEUX : un fichier qui résiste
  //    reste à la racine, intact, et la migration suivante le retentera (elle repasse à
  //    chaque sauvegarde). Ni la sauvegarde ni l'enregistrement dans `Partage/` n'échouent
  //    pour une vieille photo de laine.
  //    Décision (fix round 1, 30/11) : le marqueur de la racine est retiré QUAND MÊME. Le
  //    garder cacherait `Partage/`, donc casserait la fonction pour tout le monde et ferait
  //    atterrir l'enregistrement sous un `.nomedia` ; le retirer laisse au pire quelques
  //    vieilles photos de laine visibles dans la galerie jusqu'au prochain essai réussi,
  //    sans aucune perte de donnée. C'est le moins mauvais des deux.
  const legacyFailed = []
  const legacy = (await storage.readdir('')).filter(
    (e) => !e.isDir && e.name.startsWith(LEGACY_ROOT_YARN_PHOTO) && !WRITE_RESIDUE.test(e.name),
  )
  if (legacy.length) {
    await ensureNomedia(storage, YARN_PHOTOS_DIR)
    for (const entry of legacy) {
      try {
        await moveLegacyYarnPhoto(storage, entry.name)
      } catch (err) {
        legacyFailed.push(entry.name)
        console.warn('[gallery-visibility] photo de laine laissée à la racine', entry.name, err?.message || err)
      }
    }
  }

  // 3. EN DERNIER : le marqueur de la racine, qui cachait aussi `Partage/`. Fatal s'il échoue.
  if (await storage.exists(NOMEDIA)) await storage.remove(NOMEDIA)
  return { legacyFailed }
}
