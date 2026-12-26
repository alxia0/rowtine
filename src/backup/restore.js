// Rowtine — restauration depuis l'arborescence de sauvegarde.
// Inverse de l'orchestrateur de sauvegarde (orchestrator.js) :
// `readBackup` parcourt l'arbo (via une `BackupStorage`) et reconstruit un
// dbSnapshot prêt pour Dexie (ids d'origine préservés) ; `writeSnapshotToDb`
// remplace l'état courant de la base par ce snapshot, dans une transaction.
import { db, getSetting } from '@/db/db'
import { parseEntryId, displayEntryName, MIME_TO_EXT, MAX_BACKUP_FILE_BYTES } from './naming'
import { YARN_PHOTOS_DIR, TOOL_PHOTOS_DIR } from './serialize'
import { normalizeYarnReservations } from '@/utils/yarn-usage'
import { runReprise } from '@/db/purchases-reprise'
import { fillMissingPriceCurrency } from '@/db/price-currency-reprise'
import { DEFAULT_CURRENCY } from '@/constants/currencies'
import {
  deserializeProject,
  deserializePattern,
  deserializeYarns as deserializeYarnsRaw,
  deserializeTools,
  deserializeIndependentCounters,
  deserializePurchases,
  deserializeSuppliers,
  deserializeEvents,
  deserializeActiveDays,
  deserializeSettings,
} from './deserialize'

// Laines : `deserializeYarnsRaw` (deserialize.js) résout d'abord la photo ET la galerie de
// chaque laine — inline (ancien format : avant le 15/08/2026 pour `photo`, avant le
// 25/09/2026 pour `photos`) OU fichier `laine-photo-*` via `filesByName` (nouveau format,
// cf. serializeYarns), `missing` recevant le nom de tout fichier référencé mais absent —
// sans rien migrer côté réservations. C'est ICI, à la restauration d'une sauvegarde qui
// peut dater d'AVANT le passage au pool, qu'on applique EN PLUS cette migration-là (mêmes
// scalaires reservedFor/reservedQty que stores/yarns.js `load()`) : une sauvegarde ancienne
// sur un disque utilisateur doit rester restaurable, convertie à la volée. Idempotent : une
// laine déjà au nouveau format traverse inchangée.
export function deserializeYarns(json, filesByName = {}, missing = []) {
  return deserializeYarnsRaw(json, filesByName, missing).map((y) => {
    const patch = normalizeYarnReservations(y)
    if (!patch) return y
    const next = { ...y, ...patch }
    delete next.reservedFor
    delete next.reservedQty
    return next
  })
}

// Vrai si une sauvegarde semble présente sur le stockage : dossiers Projets/Patrons
// (créés par `backupAll` même vides — cf. orchestrator.js) ou fichiers racine
// laines.json/reglages.json. Ne garantit pas que la sauvegarde soit non vide, juste
// qu'une arborescence de sauvegarde existe.
export async function hasBackup(storage) {
  if (await storage.exists('Projets')) return true
  if (await storage.exists('Patrons')) return true
  if (await storage.exists('laines.json')) return true
  if (await storage.exists('reglages.json')) return true
  return false
}

// Suffixes des fichiers de travail laissés par une écriture interrompue : `.part`
// (document temporaire du pont natif, publié par renommage) et `.tmp` (écriture
// atomique des fichiers lourds, cf. orchestrator.js). Jamais du contenu de
// sauvegarde — toujours à ignorer à la lecture. `patron-md-sync.js::readAssetFiles`
// applique la MÊME exclusion sur les mêmes dossiers, mais en gardant son propre
// littéral plutôt que d'importer celui-ci :
// tests/unit/saf-ecriture-tranches-bornee.spec.js pin le texte source exact de
// cette regex là-bas comme garde anti-régression — les deux doivent donc rester
// alignées À LA MAIN si l'une des deux change.
const RESIDU_ECRITURE = /\.(part|tmp)$/i

// LECTURE BORNÉE (correctif revue 1.3.2). Tout fichier d'un dossier d'entrée était lu
// en base64, alors que seuls les fichiers écrits par la sauvegarde servent : une vidéo
// déposée à la main faisait planter la WebView à chaque restauration. On ne lit donc que
// les extensions que la sauvegarde écrit elle-même (images et PDF de MIME_TO_EXT, plus
// `bin`, le repli de `parseDataUrl` pour un type inconnu) et le `patron.json` imbriqué.
// Un fichier au nom légitime mais plus gros que le plafond n'est pas lu non plus, et
// l'écart est consigné : la restauration est alors incomplète, donc le dossier n'est
// pas repris (restore-service.js), rien n'y sera effacé.
// Le plafond est large : un PDF de patron ou un patron.json imbriqué de plusieurs Mo
// reste lu. Une taille 0 veut dire « inconnue » chez certains fournisseurs SAF : le
// fichier est lu, jamais écarté sur ce seul motif.
// Plafond partagé avec patron-md-sync.js, défini dans naming.js (module sans dépendance).
export { MAX_BACKUP_FILE_BYTES }
const EXTENSIONS_SAUVEGARDE = new Set([...Object.values(MIME_TO_EXT), 'bin'])
// Code d'écart, jamais une phrase (même règle que ENTITY_REJECTED plus bas).
const FILE_TOO_LARGE = 'file-too-large'

function isBackupAssetName(name) {
  if (name === 'patron.json') return true
  const dot = name.lastIndexOf('.')
  return dot !== -1 && EXTENSIONS_SAUVEGARDE.has(name.slice(dot + 1).toLowerCase())
}

// Vrai si le fichier `entry` d'un dossier d'entrée sera effectivement lu : ni dossier,
// ni résidu d'écriture, et soit le JSON principal, soit un fichier de sauvegarde sous
// le plafond. Partagé par la lecture ET par le total de la sous-barre de progression,
// sans quoi la barre n'atteindrait jamais sa fin.
function isReadEntry(entry, mainJsonName) {
  if (entry.isDir || RESIDU_ECRITURE.test(entry.name)) return false
  if (entry.name === mainJsonName) return true
  return isBackupAssetName(entry.name) && !(entry.size > MAX_BACKUP_FILE_BYTES)
}

// Construit le `filesByName` (convention documentée dans deserialize.js) d'un
// dossier d'entrée (Projets/<...> ou Patrons/<...>) : tous les fichiers du dossier
// SAUF le JSON principal (`mainJsonName`, fourni séparément déjà parsé par
// l'appelant). Un éventuel `patron.json` imbriqué (instance de patron dans un
// dossier de projet) est lu en UTF8 brut (texte JSON, pas encore parsé — c'est
// `deserializeProject` qui s'en charge) ; tous les autres fichiers (photos,
// original.pdf) sont lus en base64.
//
// `entries` est DÉJÀ lu par l'appelant (UNE readdir par dossier, en tête
// d'itération — le total du dossier doit être connu AVANT la première tranche du
// JSON principal) et `readOne` est la fonction de lecture du dossier, celle qui
// alimente la sous-barre (voir `lecteurDossier` dans readBackup) ; par défaut,
// lecture simple — les dossiers hors progression (Laines/) n'ont pas de sous-barre
// à nourrir.
async function readFolderFiles(storage, dir, mainJsonName, entries, errors, readOne) {
  const read = readOne ?? ((path, encoding) => storage.readFile(path, { encoding }))
  // SANS PROTOTYPE : les clés sont des noms de fichiers lus sur le disque. Sur un objet
  // littéral, `filesByName['__proto__'] = contenu` ne range rien — l'affectation change
  // le prototype et le fichier est perdu EN SILENCE ; en lecture, la même clé rendrait
  // `Object.prototype` pour un fichier qui n'existe pas. `Object.create(null)` ferme les
  // deux sens d'un coup (les lectures de deserialize.js gardent en plus leur `hasOwn`,
  // ce module n'étant pas le seul appelant).
  const filesByName = Object.create(null)
  for (const entry of entries) {
    if (entry.isDir) continue
    if (entry.name === mainJsonName) continue
    // Résidu d'une écriture interrompue (`<nom>.part` côté pont natif, `<nom>.tmp`
    // côté orchestrateur) : `filesByName` est consulté PAR NOM, jamais énuméré —
    // un résidu n'y servirait donc jamais, mais il serait quand même lu
    // INTÉGRALEMENT, tranche par tranche, au moment le plus lent de l'app et sur
    // l'appareil le plus faible. Une photo à moitié écrite, c'est plusieurs Mo lus
    // pour rien.
    if (RESIDU_ECRITURE.test(entry.name)) continue
    // Fichier étranger à la sauvegarde (vidéo, document déposé à la main) : jamais lu.
    if (!isBackupAssetName(entry.name)) continue
    if (entry.size > MAX_BACKUP_FILE_BYTES) {
      errors.push({ where: dir, code: FILE_TOO_LARGE, file: entry.name })
      continue
    }
    if (entry.name === 'patron.json') {
      filesByName[entry.name] = await read(`${dir}/${entry.name}`, 'utf8', entry.name)
    } else {
      filesByName[entry.name] = await read(`${dir}/${entry.name}`, 'base64', entry.name)
    }
  }
  return filesByName
}

// Construit le filesByName (même convention que readFolderFiles) des fichiers RACINE dont
// le nom commence par `prefix` — utilisé pour laine-photo-*, qui vivent à la racine de la
// sauvegarde (laines.json, contrairement à projet.json/patron.json, n'a pas de dossier).
async function readRootFilesByPrefix(storage, prefix, errors) {
  const entries = await storage.readdir('')
  // Sans prototype, même raison que `readFolderFiles` ci-dessus.
  const filesByName = Object.create(null)
  for (const entry of entries) {
    if (entry.isDir) continue
    if (!entry.name.startsWith(prefix)) continue
    if (RESIDU_ECRITURE.test(entry.name)) continue
    // Mêmes bornes que `readFolderFiles` ci-dessus.
    if (!isBackupAssetName(entry.name)) continue
    if (entry.size > MAX_BACKUP_FILE_BYTES) {
      errors.push({ where: '', code: FILE_TOO_LARGE, file: entry.name })
      continue
    }
    filesByName[entry.name] = await storage.readFile(entry.name, { encoding: 'base64' })
  }
  return filesByName
}

// Lit un JSON à la racine du stockage (ex. laines.json), ou renvoie `fallback` si
// le fichier n'existe pas (sauvegarde ancienne/partielle — pas une erreur).
//
// UN FICHIER ILLISIBLE OU MALFORMÉ NE FAIT PLUS ÉCHOUER LA RESTAURATION ENTIÈRE
// (correctif sécurité/disponibilité) : `JSON.parse` sur un `laines.json` tronqué par une
// écriture interrompue levait ici, et les projets, les patrons, les réglages — tout ce
// qui n'a rien à voir avec ce fichier — devenaient irrécupérables. Même patron défensif
// que `syncPatronMd` (patron-md-sync.js), qui enveloppe CHAQUE dossier et consigne dans
// `report.errors` : on retombe sur `fallback` et on consigne l'écart.
//
// CE QUE CE REPLI COÛTE, DIT ICI PLUTÔT QUE DÉCOUVERT PLUS TARD :
//  - `corbeille.json` illisible → aucun id en corbeille → les entrées supprimées mais
//    conservées sur disque REVIENNENT actives. Récupérable d'un geste (les resupprimer) ;
//  - `achats.json` illisible → `[]` alors que `hasPurchasesFile` reste vrai → pas de
//    reprise, budget à zéro. Récupérable aussi (ressaisie), et `ensureReprise` reste
//    disponible. Les deux valent mieux qu'une restauration qui n'aboutit jamais.
async function readRootJson(storage, path, fallback, errors) {
  if (!(await storage.exists(path))) return fallback
  try {
    return JSON.parse(await storage.readFile(path, { encoding: 'utf8' }))
  } catch (err) {
    errors?.push({ where: path, error: err?.message || String(err) })
    return fallback
  }
}

// Validation MINIMALE d'une entité restaurée, appliquée AVANT le `bulkPut`. Le JSON du
// disque est réparti tel quel (`...rest`) dans l'entité : rien ne garantit sa forme, et
// il est éditable à la main. Deux contrôles seulement, ceux dont l'absence casse tout :
//  - objet simple : un `null` dans `laines.json` fait lever le premier écran qui lit
//    `y.brand` ;
//  - `id` ENTIER : un id devenu la chaîne `"3"` (guillemets ajoutés par une édition)
//    n'est plus la même clé Dexie que `3` — tous les liens `patternId`/`projectId` qui
//    le désignent pointent alors dans le vide, en silence et définitivement.
// On ne va pas plus loin : le but est d'éviter le plantage, pas de refuser une structure
// légitime qu'on n'aurait pas prévue.
function isRestorableEntity(row) {
  return !!row && typeof row === 'object' && !Array.isArray(row) && Number.isInteger(row.id)
}

// Code d'écart — un CODE, jamais une phrase. `tests/unit/warnings-no-french.spec.js`
// refuse tout littéral de chaîne derrière un champ « error » dans `src/**` (l'écrire ici
// entre accents graves suffirait à faire échouer sa propre garde) : une phrase en dur ne
// se traduit pas, et ce rapport est destiné à être affiché un jour. Les entrées issues
// d'une exception, elles, portent le `message` natif (une variable, pas un littéral).
const ENTITY_REJECTED = 'entity-rejected'

// Même règle que ENTITY_REJECTED : un CODE, jamais une phrase (garde
// tests/unit/warnings-no-french.spec.js). Un fichier référencé par le JSON restauré
// (photo, image de galerie) mais absent du dossier — effacé à la main, écriture
// interrompue. Le fichier manquant est retiré (jamais remplacé par une image vide qui
// se graverait à la sauvegarde suivante, cf. deserialize.js::photoFromEntry).
const MISSING_ASSET = 'missing-asset'

// Pousse dans `errors` une ligne par fichier manquant consigné dans `missing`
// (rempli par deserializePattern/deserializeProject). Appelé APRÈS chaque
// désérialisation de dossier, `missing` étant partagé (projet + instance de patron).
function reportMissingAssets(missing, dir, errors) {
  for (const file of missing) errors.push({ where: dir, code: MISSING_ASSET, file })
}

// Filtre un tableau d'entités ; chaque ligne écartée est CONSIGNÉE (jamais de perte
// silencieuse — principe cardinal de la synchro MD, repris ici).
function keepEntities(rows, table, errors, where) {
  const kept = []
  for (const row of rows) {
    if (isRestorableEntity(row)) kept.push(row)
    else errors.push({ where, table, code: ENTITY_REJECTED })
  }
  return kept
}

// Parcourt l'arborescence de sauvegarde (Projets/, Patrons/, fichiers racine) et
// reconstruit un dbSnapshot prêt à écrire dans Dexie (ids d'origine préservés).
// `patterns` regroupe les patrons de bibliothèque (dont le/les `builtin`, lus sous
// Patrons/) ET les patrons d'instance (forkés pour un projet, lus dans le dossier de
// ce projet) — `writeSnapshotToDb` les remet tous dans `db.patterns` indifféremment.
// Les dossiers dont l'id figure dans `corbeille.json` sont ignorés (ni lus, ni
// ajoutés au snapshot) : un item supprimé par l'utilisateur (soft-delete) garde son
// dossier sur disque (cf. orchestrator.js) mais ne doit pas ressusciter actif à la
// restauration.
export async function readBackup(storage, { onProgress } = {}) {
  const projects = []
  const patterns = []
  const sections = []
  const counters = []
  const sessions = []
  const diagrams = []
  // Écarts consignés (même forme que `report.errors` de `syncPatronMd`) : un dossier
  // illisible, un JSON malformé, une entité écartée. Remonté dans le snapshot ;
  // `writeSnapshotToDb` n'itère que `REPLACED_TABLES`, cette clé le traverse sans effet.
  const errors = []

  // Index des ids en corbeille (`corbeille.json`, écrit par `backupAll` depuis
  // `snapshot.trashIds`) : leur dossier reste sur disque (réconciliation calée sur
  // `keepIds`, cf. orchestrator.js) mais ne doit PAS être restauré comme entité
  // active — l'utilisateur l'a supprimé, il ne doit pas ressusciter. Sauvegarde sans
  // ce fichier (ancienne, pré-fix) → ensembles vides, comportement inchangé.
  const corbeille = await readRootJson(storage, 'corbeille.json', { projects: [], patterns: [] }, errors)
  const trashedIds = {
    projects: new Set(Array.isArray(corbeille?.projects) ? corbeille.projects : []),
    patterns: new Set(Array.isArray(corbeille?.patterns) ? corbeille.patterns : []),
  }

  // Progression. Les entrées en corbeille sont écartées
  // AVANT le comptage : autrefois filtrées dans la boucle, elles auraient gonflé
  // `total` sans jamais faire avancer `done` — la barre se serait arrêtée avant la
  // fin sur toute sauvegarde contenant un élément supprimé.
  const projectEntries = (await storage.exists('Projets'))
    ? (await storage.readdir('Projets')).filter(
        (e) => e.isDir && !trashedIds.projects.has(parseEntryId(e.name)),
      )
    : []
  const patternEntries = (await storage.exists('Patrons'))
    ? (await storage.readdir('Patrons')).filter(
        (e) => e.isDir && !trashedIds.patterns.has(parseEntryId(e.name)),
      )
    : []
  const total = projectEntries.length + patternEntries.length
  let done = 0
  // `current` : nom lisible du dossier EN COURS de lecture (le suffixe « [id] » est un
  // détail de stockage — cf. displayEntryName). Le report initial porte une chaîne vide
  // (rien n'est encore lu) ; le `finally` de chaque dossier ré-émet SANS argument →
  // `current: undefined` → le reporter de progress.js GARDE le libellé précédent
  // (sémantique `??` des autres champs) pendant que le dossier se termine.
  // `sub` partage le même canal : absent → on garde, null → on tue la
  // sous-barre, objet → on la remplace.
  const report = onProgress
    ? (current, sub) => onProgress({ phase: 'read', done, total, current, sub })
    : null
  report?.('')

  // Sous-barre du dossier EN COURS (retour d'usage sur marisol-shawl : ~8 Mo
  // figés 10-25 s, « j'ai cru qu'il avait planté »). Le nom du dossier seul ne suffit
  // pas : entre deux avancées de la barre principale, il faut du MOUVEMENT — chaque
  // tranche réussie de chaque fichier du dossier ré-émet la progression avec
  // `sub {file, done, total}` : le fichier nommé, le cumul d'OCTETS DU DOSSIER, le
  // total du dossier.
  //
  // Préparé à partir des entries DÉJÀ lus du dossier (UNE readdir par itération, AVANT
  // le JSON principal : c'est lui la majorité des octets — patron.json d'un dossier
  // marisol —, la sous-barre doit vivre dès sa première tranche, pas après les
  // petites pièces). total = Σ des tailles CONNUES des fichiers qui seront lus :
  // le JSON principal EST inclus (il fait partie des entries), les résidus
  // d'écriture exclus (ils ne sont jamais lus). Taille inconnue → total 0 → sub:null
  // ÉMIS EXPLICITEMENT, pour tuer la sous-barre héritée du dossier précédent :
  // DocumentFile.length() rend 0 chez certains fournisseurs SAF — on se MASQUE, on
  // n'invente jamais une progression sur des tailles absentes. L'appelant sans
  // onProgress (sauvegarde de fond) ne paie rien : lecture simple.
  const lecteurDossier = (entries, mainJsonName) => {
    const lectureSimple = (path, encoding) => storage.readFile(path, { encoding })
    if (!onProgress) return lectureSimple
    const subTotal = entries
      .filter((e) => isReadEntry(e, mainJsonName))
      .reduce((somme, e) => somme + (e.size > 0 ? e.size : 0), 0)
    if (subTotal <= 0) {
      report?.(undefined, null)
      return lectureSimple
    }
    let dejaLus = 0
    return async (path, encoding, file) => {
      const socle = dejaLus
      let cumul = 0
      const contenu = await storage.readFile(path, {
        encoding,
        onChunk: (n) => {
          cumul = n
          report?.(undefined, { file, done: socle + n, total: subTotal })
        },
      })
      dejaLus = socle + cumul
      return contenu
    }
  }

  // UN DOSSIER ABÎMÉ N'EMPORTE PLUS LES AUTRES (correctif sécurité/disponibilité). Ces
  // deux boucles enchaînaient `readFile` + `JSON.parse` + désérialisation sans aucun
  // filet : un seul sous-dossier créé à la main, un `projet.json` tronqué par une
  // écriture interrompue, un item de galerie sans `src` ni `name` — et TOUTE la
  // restauration échouait, sur un chemin qui n'a par ailleurs aucune autre porte de
  // sortie que le bouton destructeur « Repartir de zéro ». Même patron défensif que
  // `syncPatronMd` (patron-md-sync.js) : chaque dossier dans son propre `try`/`catch`,
  // l'écart consigné dans `errors`, et on continue avec le suivant. `done++`/`report?.()`
  // restent DANS le `finally` — sinon la barre de progression s'arrêterait avant la fin
  // dès qu'un dossier est écarté (le défaut déjà corrigé pour la corbeille, plus haut).
  for (const entry of projectEntries) {
    const dir = `Projets/${entry.name}`
    // Annoncé AVANT le try, avec sub:null EXPLICITE : sans lui, le reporter garderait
    // la sous-barre (PLEINE) du dossier PRÉCÉDENT sous le nom du nouveau pendant le
    // readdir et la première tranche (~1-3 s, avec le nom de l'ANCIEN fichier dans le
    // libellé) — un dossier qui commence repart à zéro, toujours. (Le `finally` ne
    // ré-émet qu'à la fin, sans current ni sub.)
    report?.(displayEntryName(entry.name), null)
    try {
      // UNE readdir du dossier, AVANT le JSON principal (cf. lecteurDossier) : le
      // total du dossier en découpe et la sous-barre vit dès la première tranche du
      // gros fichier. Même comptage d'appels qu'avant ce changement : readFolderFiles ne
      // fait plus le sien, il reçoit ces entries.
      const entries = await storage.readdir(dir)
      const lire = lecteurDossier(entries, 'projet.json')
      const projetJson = JSON.parse(await lire(`${dir}/projet.json`, 'utf8', 'projet.json'))
      const filesByName = await readFolderFiles(storage, dir, 'projet.json', entries, errors, lire)
      const missing = []
      const restored = deserializeProject(projetJson, filesByName, missing)
      reportMissingAssets(missing, dir, errors)

      // Le projet lui-même est écarté EN ENTIER s'il ne passe pas la validation : sans
      // id entier, ses sections/compteurs/sessions pointeraient vers un projet qui
      // n'existe pas — mieux vaut un projet manquant, visible, que des orphelins.
      if (!isRestorableEntity(restored.project)) {
        errors.push({ where: dir, table: 'projects', code: ENTITY_REJECTED })
        continue
      }
      projects.push(restored.project)
      sections.push(...keepEntities(restored.sections, 'sections', errors, dir))
      counters.push(...keepEntities(restored.counters, 'counters', errors, dir))
      sessions.push(...keepEntities(restored.sessions, 'sessions', errors, dir))
      diagrams.push(...keepEntities(restored.diagrams, 'diagrams', errors, dir))
      if (restored.instancePattern) {
        patterns.push(...keepEntities([restored.instancePattern], 'patterns', errors, dir))
      }
    } catch (err) {
      errors.push({ where: dir, error: err?.message || String(err) })
    } finally {
      done++
      report?.()
    }
  }

  for (const entry of patternEntries) {
    const dir = `Patrons/${entry.name}`
    // Même annonce que la boucle projets : nom + sub:null AVANT le try (cf.
    // commentaire plus haut), readdir unique EN TÊTE de try, lectures via le lecteur
    // à sous-barre.
    report?.(displayEntryName(entry.name), null)
    try {
      const entries = await storage.readdir(dir)
      const lire = lecteurDossier(entries, 'patron.json')
      const patronJson = JSON.parse(await lire(`${dir}/patron.json`, 'utf8', 'patron.json'))
      const filesByName = await readFolderFiles(storage, dir, 'patron.json', entries, errors, lire)
      const missing = []
      patterns.push(...keepEntities([deserializePattern(patronJson, filesByName, missing)], 'patterns', errors, dir))
      reportMissingAssets(missing, dir, errors)
    } catch (err) {
      errors.push({ where: dir, error: err?.message || String(err) })
    } finally {
      done++
      report?.()
    }
  }

  // Les photos de laine vivent sous `Laines/` depuis le 21/08/2026, et vivaient à la
  // RACINE avant. On lit les deux et on les fusionne — indexées par NOM dans les deux cas,
  // puisque laines.json n'a jamais porté que le nom.
  // ⚠️ La lecture de la racine n'est PAS provisoire : une sauvegarde oubliée sur un
  // support ancien restaurerait sinon des laines sans leurs photos, EN SILENCE. Le nouvel
  // endroit gagne en cas de collision de nom (même nom = même contenu, le hash le garantit).
  // `Object.assign(Object.create(null), …)` et NON `{ ...a, ...b }` : répandre dans un
  // objet littéral rendrait un prototype à la fusion, réouvrant exactement le trou que
  // `readFolderFiles`/`readRootFilesByPrefix` viennent de fermer.
  // Le dossier `Laines/` peut ne pas exister (sauvegarde d'avant le 21/08/2026) — sa
  // lecture ne doit pas faire échouer le reste.
  const yarnPhotoFiles = Object.assign(
    Object.create(null),
    await readRootFilesByPrefix(storage, 'laine-photo-', errors),
  )
  try {
    // readdir passé au site d'appel (readFolderFiles n'en fait plus lui-même) ;
    // pas de `lecteurDossier` ici — les photos de laine sont hors progression dossier
    // par dossier (elles ne comptent dans aucun `total`), lecture simple.
    Object.assign(
      yarnPhotoFiles,
      await readFolderFiles(
        storage,
        YARN_PHOTOS_DIR,
        null,
        await storage.readdir(YARN_PHOTOS_DIR),
        errors,
      ),
    )
  } catch (err) {
    errors.push({ where: YARN_PHOTOS_DIR, error: err?.message || String(err) })
  }
  // `yarnMissing` : partagé entre `photo` et `photos` de toutes les laines (même
  // convention que `missing` pour un dossier projet/patron) — un fichier de galerie
  // manquant suit la même règle qu'une photo de patron manquante, cf. reportMissingAssets.
  const yarnMissing = []
  const yarns = keepEntities(
    deserializeYarns(await readRootJson(storage, 'laines.json', [], errors), yarnPhotoFiles, yarnMissing),
    'yarns',
    errors,
    'laines.json',
  )
  reportMissingAssets(yarnMissing, YARN_PHOTOS_DIR, errors)

  // Outils : photos sous `Outils/` uniquement (jamais de repli « racine » : les outils n'ont
  // jamais eu de photo à la racine). `Outils/` absent (sauvegarde d'avant le stock d'outils)
  // ne fait pas échouer le reste, et `outils.json` absent rend `[]` sans erreur.
  const toolPhotoFiles = Object.create(null)
  try {
    Object.assign(
      toolPhotoFiles,
      await readFolderFiles(storage, TOOL_PHOTOS_DIR, null, await storage.readdir(TOOL_PHOTOS_DIR), errors),
    )
  } catch (err) {
    errors.push({ where: TOOL_PHOTOS_DIR, error: err?.message || String(err) })
  }
  const toolMissing = []
  const tools = keepEntities(
    deserializeTools(await readRootJson(storage, 'outils.json', [], errors), toolPhotoFiles, toolMissing),
    'tools',
    errors,
    'outils.json',
  )
  reportMissingAssets(toolMissing, TOOL_PHOTOS_DIR, errors)
  const independentCounters = keepEntities(
    deserializeIndependentCounters(await readRootJson(storage, 'compteurs.json', [], errors)),
    'counters',
    errors,
    'compteurs.json',
  )
  const settings = deserializeSettings(await readRootJson(storage, 'reglages.json', {}, errors))
  // `readRootJson` rend le repli quand le fichier n'existe pas — on veut savoir LEQUEL
  // des deux cas s'est produit : une sauvegarde d'avant l'ajout des achats (pas de fichier) doit
  // faire reconstruire l'historique (cf. `writeSnapshotToDb`), une sauvegarde vide
  // (fichier présent, tableau vide) non — l'utilisateur a le droit d'avoir zéro achat.
  const hasPurchasesFile = await storage.exists('achats.json')
  const purchases = keepEntities(
    deserializePurchases(await readRootJson(storage, 'achats.json', [], errors)),
    'purchases',
    errors,
    'achats.json',
  )

  // Fournisseurs. ⛔ Fichier ABSENT (sauvegarde d'avant ce lot) ≠ fichier présent et vide :
  // absent, la clé `suppliers` reste hors du snapshot et `writeSnapshotToDb` NE TOUCHE PAS la
  // table (les fiches déjà saisies survivent, la reprise des boutiques d'outils les relie au
  // prochain lancement) ; présent (même `[]`), la table est remplacée comme les autres.
  // Fichier ILLISIBLE (JSON invalide) : traité comme absent pour cette table (repli `null`),
  // l'erreur restant consignée dans `errors` ; ces fiches saisies à la main n'ont aucune autre source.
  const suppliersJson = (await storage.exists('fournisseurs.json'))
    ? await readRootJson(storage, 'fournisseurs.json', null, errors)
    : null
  const suppliers =
    suppliersJson === null
      ? undefined
      : keepEntities(deserializeSuppliers(suppliersJson), 'suppliers', errors, 'fournisseurs.json')

  // Événements du calendrier : même règle que les fournisseurs. Absent OU illisible (erreur
  // consignée) : clé hors du snapshot, table intacte (saisie à la main, aucune autre source) ;
  // présent et valide (même `[]`) : table remplacée. Les lignes mal formées sont gardées telles
  // quelles (jamais réécrites ni supprimées) : `eventsByDay` les ignore.
  const eventsJson = (await storage.exists('evenements.json'))
    ? await readRootJson(storage, 'evenements.json', null, errors)
    : null
  const events =
    eventsJson === null ? undefined : keepEntities(deserializeEvents(eventsJson), 'events', errors, 'evenements.json')

  // Journal des jours actifs (lot 2). ⛔ PAS de drapeau « fichier présent ? » à la manière de
  // `hasPurchasesFile` : celui-là ne sert qu'à déclencher `runReprise`, une RECONSTRUCTION. Ici
  // il n'y a rien à reconstruire — l'information n'existe nulle part ailleurs qu'ici. Fichier
  // absent (sauvegarde d'avant l'ajout de ce journal) → `[]` → table vidée → la série retombe sur les seules
  // sessions. Dégradation propre, jamais une erreur.
  // ⛔ PAS de `keepEntities` ici : `activeDays` est clé par `day` (chaîne), pas par un
  // `id` entier — le même filtre y écarterait TOUTES les lignes. Même remarque pour
  // `settings`, clé par `key`.
  const activeDays = deserializeActiveDays(await readRootJson(storage, 'jours-actifs.json', [], errors))

  return {
    // Le canal d'écarts n'apparaît QUE s'il a quelque chose à dire : sur le chemin
    // nominal (le cas de très loin le plus fréquent), le snapshot garde exactement la
    // forme qu'il avait avant ce correctif. Les appelants lisent `snapshot.errors || []`.
    ...(errors.length ? { errors } : {}),
    projects,
    patterns,
    sections,
    counters: [...counters, ...independentCounters],
    sessions,
    diagrams,
    yarns,
    tools,
    purchases,
    ...(suppliers ? { suppliers } : {}),
    ...(events ? { events } : {}),
    activeDays,
    hasPurchasesFile,
    settings,
  }
}

// Tables de données remplacées telles quelles par le contenu du dbSnapshot
// (contrairement à `settings`, fusionnée — cf. plus bas). `purchases` DOIT y être :
// sans ça, une restauration AJOUTERAIT les achats du snapshot à ceux déjà en base
// au lieu de les remplacer (budget doublé).
// `activeDays` (journal des jours actifs, lot 2) DOIT y être : restaurer, c'est remettre
// l'appareil dans l'état de la sauvegarde. Un `bulkPut` sans `clear()` préalable laisserait en
// place des jours qui n'appartiennent pas à l'état restauré — la série mentirait dans l'autre
// sens. La clé primaire étant le jour, le `bulkPut` lui-même ne peut créer aucun doublon.
const REPLACED_TABLES = ['projects', 'patterns', 'sections', 'diagrams', 'counters', 'sessions', 'yarns', 'tools', 'suppliers', 'events', 'purchases', 'activeDays']

// Remplace l'état courant de la base par `dbSnapshot`, dans une transaction :
// chaque table est vidée puis repeuplée (`bulkPut`, ids d'origine préservés).
// `trash` (corbeille) est vidée — elle n'est pas sauvegardée (cf. plan). `settings`
// n'est PAS simplement remplacée : on part des réglages courants et on les
// surcharge avec ceux du snapshot, pour préserver les clés exclues de la
// sauvegarde (secrets tiers, session active — cf. EXCLUDED_SETTINGS_KEYS dans
// serialize.js) plutôt que de les perdre silencieusement à la restauration.
export async function writeSnapshotToDb(dbSnapshot) {
  await db.transaction(
    'rw',
    [
      db.projects,
      db.patterns,
      db.sections,
      db.diagrams,
      db.counters,
      db.sessions,
      db.yarns,
      db.tools,
      db.suppliers,
      db.events,
      db.purchases,
      db.activeDays,
      db.settings,
      db.trash,
    ],
    async () => {
      for (const table of REPLACED_TABLES) {
        // `suppliers` absent du snapshot = sauvegarde sans fournisseurs.json : table intacte.
        if (table === 'suppliers' && dbSnapshot.suppliers === undefined) continue
        if (table === 'events' && dbSnapshot.events === undefined) continue
        await db[table].clear()
        const rows = dbSnapshot[table]
        if (rows && rows.length) await db[table].bulkPut(rows)
      }

      const currentSettings = await db.settings.toArray()
      const restoredKeys = new Set((dbSnapshot.settings || []).map((s) => s.key))
      const preserved = currentSettings.filter((s) => !restoredKeys.has(s.key))
      const mergedSettings = [...(dbSnapshot.settings || []), ...preserved]
      await db.settings.clear()
      if (mergedSettings.length) await db.settings.bulkPut(mergedSettings)

      await db.trash.clear()
    },
  )

  // Reprise de l'historique d'achat (`purchases-reprise.js`) — DÉCLENCHÉE
  // ICI, sur `hasPurchasesFile`, PAS sur le drapeau `settings` (`ensureReprise`
  // serait le mauvais choix) : ce drapeau vit dans la table `settings`, qui est
  // FUSIONNÉE et non remplacée ci-dessus — il peut donc être déjà posé sur une
  // base qui restaure une sauvegarde ANCIENNE (d'avant ce lot, sans achats.json).
  // `ensureReprise` ne ferait alors rien : l'utilisatrice retrouverait un stock
  // rempli et un budget à zéro. `runReprise` force la reconstruction à chaque
  // fois qu'une sauvegarde sans achats.json est restaurée ; il reste sans danger
  // à rejouer car il saute lui-même les laines qui ont déjà une ligne (2e garde,
  // cf. purchases-reprise.js).
  // Fichier présent (même vide) → l'utilisatrice a le droit d'avoir zéro achat,
  // on ne reconstruit rien. Aucune laine restaurée → rien à reconstruire non plus.
  if (dbSnapshot.hasPurchasesFile === false && dbSnapshot.yarns?.length) {
    const currency = (await getSetting('currency')) ?? DEFAULT_CURRENCY
    try {
      await runReprise(currency)
    } catch {
      // La transaction ci-dessus a DÉJÀ committé (correctif de revue) :
      // projets/patrons/laines/réglages de l'utilisatrice sont restaurés, quoi qu'il
      // arrive à la reprise du budget. Faire échouer TOUTE la restauration pour un
      // souci sur `runReprise` serait pire que le problème que cette reprise règle
      // (avant ce lot, `writeSnapshotToDb` était intégralement atomique — un rollback
      // sur exception était vrai ; ce n'est plus le cas UNIQUEMENT pour ce bout hors
      // transaction, volontairement, pour ne pas perdre le reste). Rattrapage sûr et
      // déjà en place : `runReprise` ne pose `REPRISE_FLAG` (settings) qu'À LA FIN,
      // une fois toutes les laines traitées (cf. purchases-reprise.js) — s'il lève en
      // cours de route, le drapeau reste absent, et l'`ensureReprise` du prochain
      // lancement (App.vue, onMounted) reconstruira alors ce qui n'a pas pu l'être ici.
    }
  }

  // Devise des prix de laine, d'outil et de patron : une sauvegarde d'avant ce lot n'en porte pas. Hors
  // transaction (déjà committée), avec la devise des réglages RESTAURÉS, comme `runReprise`
  // ci-dessus. Idempotente, sans drapeau : si elle échoue, le prochain lancement (App.vue) la rejoue.
  try {
    const currency = (await getSetting('currency')) ?? DEFAULT_CURRENCY
    await fillMissingPriceCurrency(currency)
  } catch {
    // Le reste est restauré ; rattrapage au prochain lancement.
  }
}
