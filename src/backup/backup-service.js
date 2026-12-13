// Rowtine — service de sauvegarde runtime. Sélectionne le stockage SAF (Capacitor), vérifie la
// permission (sans la redemander — la demande est un geste explicite dans les
// Réglages), orchestre collecte + écriture, et horodate la dernière sauvegarde.
import { Capacitor } from '@capacitor/core'
import { SafBackupStorage } from './saf-storage'
import { hasFolder } from './saf-folder'
import { collectBackupData } from './collect'
import { backupAll } from './orchestrator'
import { setSetting } from '@/db/db'
import { suppressAutoBackup } from './auto-backup'
import { hasBackup } from './restore'
import { recordBackupDecision } from './backup-decision'
import { writeManifest } from './backup-manifest'
import { writeToPartage } from './partage'

// Sélectionne le stockage : SAF si un dossier est désigné, sinon null
// (web/dev, ou natif sans dossier désigné). Le repli MANAGE (héritage) a été
// retiré — le backend natif reste présent (`native-storage.js`)
// mais n'est plus utilisé nulle part ; sa suppression est prévue séparément. Async car
// `hasFolder()` interroge le plugin natif.
export async function getBackupStorage() {
  if (!Capacitor.isNativePlatform()) return null
  if (await hasFolder()) return new SafBackupStorage()
  return null
}

// Garde de permission unifiée : SAF est autorisé dès qu'un dossier est désigné
// (hasFolder implique la permission persistée). Le repli sur la permission
// MANAGE (« accès à tous les fichiers ») a été retiré.
export async function getBackupPermissionOk() {
  return hasFolder()
}

// Exécute une sauvegarde complète.
// - Pas de stockage natif (web/dev, ou natif sans dossier SAF désigné) → { ok:false, skipped:'web' }.
// - Dossier SAF non désigné → { ok:false, skipped:'permission' }
//   (on ne demande PAS la désignation ici : c'est un geste explicite proposé dans les Réglages).
// - Sinon : collecte le snapshot, écrit l'arborescence, horodate `lastBackupAt`.
// - Toute erreur en cours de route → { ok:false, error } (jamais d'exception qui remonte).
// `force` est accepté pour l'appel manuel (bouton « Sauvegarder maintenant ») —
// réservé pour un usage futur ; aucune sauvegarde n'est throttlée à ce niveau.
//
// Correctif revue (exclusion mutuelle backup↔sync) : drapeau
// « une sauvegarde tourne actuellement » — vrai le temps de l'exécution
// RÉELLE de `runBackup` (n'importe quel déclencheur : tir de debounce, flush à
// la pause, appel explicite « Sauvegarder maintenant »), faux sinon, remis en
// `finally`. Consommé par `syncPatronMd` (patron-md-sync.js) pour ne jamais
// démarrer une synchro pendant qu'une sauvegarde touche encore le dossier SAF
// (les deux écrivent/lisent la même arborescence — jamais concurrent).
let backupRunning = false

// SÉRIALISATION DES SAUVEGARDES (correctif revue de l'écriture par tranches).
// `backupRunning` ne servait qu'à ÉCONDUIRE une synchro MD ; rien n'empêchait deux
// `runBackup` de tourner en même temps. Le débounce ne couvre qu'un seul chemin
// (`isAutoBackupSuppressed`), pas les deux appelants DIRECTS de « Repartir de zéro »
// (SafFolderSection, BackupDecisionPrompt), dont le verrou local ne pare qu'un
// double clic sur SON propre bouton.
//
// C'était bénin AVANT le tranchage : deux `writeFile` concurrents sur `laines.json`,
// le dernier gagnait, le fichier restait COMPLET. Depuis, les deux passes partagent
// `laines.json.part` — A crée et écrit A0 ; B efface le .part de A et écrit B0 ; A
// ajoute A1 par-dessus B0 (son décalage retombe juste, la garde de séquence ne voit
// rien) ; B est éconduit ; A publie `B0+A1+A2` SOUS LE NOM FINAL. `readRootJson` lève
// alors sur un JSON mélangé et la restauration échoue EN ENTIER — exactement ce que
// cette sérialisation prétend rendre impossible.
//
// SÉRIALISER, pas éconduire : `overwriteBackup: true` est un geste destructeur
// explicite, confirmé par une boîte de dialogue — il ne doit pas devenir un no-op
// silencieux parce qu'une sauvegarde automatique passait par là. Chaîne de promesses
// plutôt que drapeau + attente : deux attentes réveillées par le même drapeau
// repartiraient ENSEMBLE, ce que ce correctif doit justement empêcher. Le maillon
// avale l'échec des deux côtés — une sauvegarde ratée ne doit pas empoisonner toutes
// les suivantes.
let backupChain = Promise.resolve()

// Enregistrements dans `Partage/` demandés PENDANT qu'une sauvegarde tourne : ils prennent
// la main à la prochaine opération du dossier (ou à la fin de la sauvegarde, s'il n'y en a plus),
// cf. `saveToPartage`.
const urgentJobs = []

// Sauvegardes demandées et pas encore terminées (en file OU en cours). Compté SYNCHRONEMENT dans
// `runBackup`, décompté à la fin de son exécution (succès, échec ou sortie anticipée), dans le
// même segment que la retombée de `backupRunning`. `backupRunning` seul ne suffisait pas : une
// sauvegarde EN FILE derrière un enregistrement n'a pas encore posé le drapeau, et un second
// enregistrement prenait alors son rang dans `backupChain` DERRIÈRE toute la sauvegarde (le
// symptôme d'origine des 5 minutes, par exemple depuis le badge, qui a son propre bouton).
let pendingBackups = 0

async function runUrgentJobs() {
  while (urgentJobs.length) {
    const job = urgentJobs.shift()
    try {
      await job()
    } catch {
      // `saveToPartageSerialized` ne lève jamais ; une exception ne doit en tout cas pas
      // faire échouer la sauvegarde qui lui a prêté la main.
    }
  }
}

// Le stockage de la sauvegarde, enveloppé : chaque opération (lecture, écriture, liste...)
// laisse d'abord passer les enregistrements en attente. Ils tournent donc entre deux
// opérations, dans le même fil d'attente que la sauvegarde : jamais deux écritures à la fois
// (cf. le commentaire de `backupChain`, deux écritures simultanées se partageraient le `.part`).
function yieldingStorage(storage) {
  return new Proxy(storage, {
    get(target, prop) {
      const member = target[prop]
      if (typeof member !== 'function') return member
      return async (...args) => {
        await runUrgentJobs()
        return member.apply(target, args)
      }
    },
  })
}

// Import dynamique de patron-md-sync (et non statique) : patron-md-sync.js
// importe déjà `isAutoBackupRunning` de CE module de façon statique (voir son
// en-tête) — un import statique symétrique ici refermerait le cycle
// backup-service.js ↔ patron-md-sync.js dès l'évaluation des modules. En ne
// résolvant `isSyncRunning`/`whenSyncIdle` qu'au moment de l'appel (jamais
// pendant le chargement), le cycle ne se referme jamais tant que les modules
// sont en cours d'évaluation (même stratégie que `callRunBackup` dans
// auto-backup.js).

export function isAutoBackupRunning() {
  return backupRunning
}

// Anti-boucle : les écritures DB propres à la sauvegarde tournent sous
// `suppressAutoBackup` (pas la collecte ni l'écriture SAF, cf.
// `runBackupSerialized`) — `setSetting('lastBackupAt')` ci-dessous est lui-même
// une écriture DB qui, sans cette suppression, réarmerait indéfiniment la
// sauvegarde débouncée via le hook Dexie (`src/db/db.js`).
export function runBackup(options = {}) {
  // Le rang dans la file est pris SYNCHRONEMENT, à l'appel : deux appels lancés dans
  // le même tour de boucle d'événements ne peuvent pas se retrouver côte à côte.
  // L'appelant reçoit SA promesse (`run`), pas la queue de chaîne — les deux écrans
  // qui lisent `res.ok` gardent donc bien leur propre résultat.
  pendingBackups += 1
  const run = backupChain.then(() => runBackupSerialized(options))
  // Le maillon avale l'échec DES DEUX CÔTÉS, et c'est lui qui porte la garantie.
  // `runBackupSerialized` rattrape presque tout en interne et RÉSOUT `{ ok:false }` —
  // mais pas la résolution du module de synchro ni l'attente de `whenSyncIdle` : elles
  // vivent bien dans son `try` (dont le `finally` relâche `backupRunning`), mais ce
  // `try` n'a PAS de `catch`, donc elles rejettent pour de bon. Sans `() => {}`, la
  // chaîne resterait rejetée et la sauvegarde SUIVANTE serait refusée sans même être
  // tentée : une seule anomalie passagère condamnerait toutes les sauvegardes de la
  // session.
  //
  // Pas de second gestionnaire sur `backupChain.then(…)` en revanche : il serait
  // INATTEIGNABLE puisque ce maillon-ci ne rejette jamais. Du code mort qui aurait
  // l'air d'une garde.
  backupChain = run.then(
    () => {},
    () => {},
  )
  return run
}

// Enregistre des images dans `Partage/` (badge et photos d'un projet, cf. partage.js).
// Rend `{ ok:true, written }`, ou `{ ok:false, skipped:'web'|'permission' }`, ou
// `{ ok:false, error }` : jamais d'exception qui remonte, comme `runBackup`.
//
// Prend son rang dans la MÊME file que les sauvegardes (`backupChain`) : la migration des
// marqueurs (gallery-visibility.js) écrit `.nomedia` dans les mêmes dossiers qu'une
// sauvegarde, et deux écritures simultanées du même chemin se partagent le `.part` du pont
// natif (cf. le commentaire de `backupChain`).
//
// Accès perdu (dossier supprimé, accès SAF retiré) : même diagnostic que la sauvegarde,
// `hasFolder()` faux → `skipped:'permission'`. L'écran le dit et propose de choisir le
// dossier, comme les Réglages (cf. usePartageSave.js).
//
// ⚠️ Mais PAS derrière une sauvegarde qui TOURNE (défaut vu sur le Huawei, 02/12/2026) : une
// sauvegarde complète réécrit tous les `patron.json` un à un et dure plusieurs minutes ;
// l'enregistrement attendait la fin de la file, bouton grisé, sans un message, `Partage/`
// absent pendant 5 minutes. Il se glisse donc ENTRE deux opérations de la sauvegarde
// (`yieldingStorage`) : jamais en même temps qu'une écriture, et fait en quelques secondes.
//
// Sauvegarde seulement EN FILE (`pendingBackups`) : même traitement. L'enregistrement attend
// la première opération du dossier de cette sauvegarde (ou son `finally` si elle sort tôt),
// pas sa fin.
export function saveToPartage(items, { onProgress } = {}) {
  if (backupRunning || pendingBackups > 0) {
    return new Promise((resolve) => {
      urgentJobs.push(async () => {
        // Le travail résout lui-même, même s'il lève : `runUrgentJobs` avale l'exception, et
        // l'appelant attendrait sinon pour toujours (bouton grisé).
        try {
          resolve(await saveToPartageSerialized(items, { onProgress }))
        } catch (e) {
          resolve({ ok: false, error: e?.message || String(e) })
        }
      })
    })
  }
  const run = backupChain.then(() => saveToPartageSerialized(items, { onProgress }))
  backupChain = run.then(
    () => {},
    () => {},
  )
  return run
}

async function saveToPartageSerialized(items, { onProgress }) {
  try {
    let storage
    // Seam e2e (build de test seulement, éliminé en production comme celui de photo.js) :
    // le web n'a pas de pont SAF. Playwright pose `window.__E2E_PARTAGE__` à `true` pour un
    // stockage en mémoire (exposé en `__E2E_PARTAGE_STORAGE__`, avec un délai facultatif
    // par image `__E2E_PARTAGE_DELAY__`), ou à 'permission' pour l'accès perdu.
    const seam = import.meta.env.VITE_E2E && typeof window !== 'undefined' ? window.__E2E_PARTAGE__ : undefined
    if (seam === 'permission') return { ok: false, skipped: 'permission' }
    if (seam) {
      const { MemoryBackupStorage } = await import('./memory-storage')
      storage = window.__E2E_PARTAGE_STORAGE__ ||= new MemoryBackupStorage()
      const delay = Number(window.__E2E_PARTAGE_DELAY__) || 0
      if (delay) {
        const mem = storage
        const pause = () => new Promise((r) => setTimeout(r, delay))
        storage = {
          mkdir: (p) => mem.mkdir(p),
          exists: (p) => mem.exists(p),
          readdir: (p) => mem.readdir(p),
          remove: (p) => mem.remove(p),
          rename: (a, b) => mem.rename(a, b),
          writeFile: async (...args) => {
            await pause()
            return mem.writeFile(...args)
          },
        }
      }
    } else {
      if (!Capacitor.isNativePlatform()) return { ok: false, skipped: 'web' }
      if (!(await hasFolder())) return { ok: false, skipped: 'permission' }
      storage = new SafBackupStorage()
    }
    const { written } = await writeToPartage(storage, items, { onProgress })
    return { ok: true, written }
  } catch (e) {
    return { ok: false, error: e?.message || String(e) }
  }
}

async function runBackupSerialized({ force = false, overwriteBackup = false, onProgress } = {}) {
  void force
  // Correctif revue finale (Important) : l'ancienne garde n'existait que côté
  // `callRunBackup` (chemin debounce/flush) — un appelant DIRECT de
  // `runBackup` (ex. bouton « Synchroniser maintenant », SafFolderSection.vue)
  // la contournait et pouvait tourner PENDANT une synchro MD en cours sur le
  // même dossier SAF. En posant la garde ICI, à l'entrée même de `runBackup`,
  // TOUT appelant (présent ou futur) en bénéficie — défense en profondeur,
  // la garde de `callRunBackup` reste en place par ailleurs.
  // ⚠️ LE DRAPEAU EST POSÉ AVANT L'ATTENTE, PAS APRÈS (correctif de revue).
  // L'ordre inverse laissait grande ouverte la fenêtre que cette garde existe pour
  // fermer : `whenSyncIdle()` ne promet que « plus aucune synchro À CET INSTANT ».
  // Entre sa résolution et la pose du drapeau, `syncPatronMd` — qui n'est éconduite
  // que par `isAutoBackupRunning()`, encore faux — pouvait démarrer un nouveau
  // passage, et sauvegarde et synchro repartaient ensemble sur la MÊME arborescence
  // SAF. En posant le drapeau d'abord, toute synchro tentée pendant l'attente est
  // éconduite (`skipped:'backup-running'`) : la fenêtre n'existe plus.
  backupRunning = true
  try {
    const { isSyncRunning, whenSyncIdle } = await import('./patron-md-sync')
    if (isSyncRunning()) await whenSyncIdle()
    // SUPPRESSION EN DEUX MORCEAUX, PAS AUTOUR DE TOUT LE PASSAGE. Elle n'existe que
    // pour les écritures DB de la sauvegarde ELLE-MÊME (`lastBackupAt`, décision,
    // identifiant d'appareil créé au premier appel) — cf. `runBackup`. Posée autour de
    // la collecte et de l'écriture SAF (des dizaines de secondes), elle avalait aussi les
    // mutations de l'utilisatrice faites PENDANT ce temps : postérieures à la collecte,
    // absentes du snapshot, et jamais programmées (`scheduleAutoBackup` sort sans rien
    // armer sous suppression) — le dossier restait sur l'état antérieur jusqu'à la
    // mutation suivante, `flushAutoBackup` n'ayant rien à envoyer à la mise en veille.
    // Hors suppression, une telle mutation arme le débounce, et le passage suivant
    // prend son rang dans `backupChain` derrière celui-ci.
    try {
      const pre = await suppressAutoBackup(async () => {
        const storage = await getBackupStorage()
        if (!storage) return { done: { ok: false, skipped: 'web' } }
        if (!(await getBackupPermissionOk())) return { done: { ok: false, skipped: 'permission' } }

        // Garde anti-écrasement. Posée ICI, à l'entrée du
        // point destructeur, et non dans `callRunBackup` : l'en-tête de ce fichier
        // documente que la garde d'exclusion backup↔sync avait fait cette erreur et
        // était contournée par les appelants directs. Ici, les quatre déclencheurs la
        // traversent — minuterie débouncée, `flushAutoBackup` à la mise en veille,
        // bouton « Synchroniser maintenant », et tout appelant futur.
        //
        // `overwriteBackup` est la SEULE porte de sortie (bouton « Repartir de zéro »,
        // avec confirmation). ⚠️ `force` ne l'ouvre PAS : il est déjà passé par
        // « Synchroniser maintenant », qui doit rester soumis à la garde.
        const { isBackupPaused } = await import('./backup-pause')
        if (!overwriteBackup && (await isBackupPaused(storage))) {
          return { done: { ok: false, skipped: 'restorable' } }
        }

        // Le dossier était-il vide AVANT cette écriture ? Décisif : c'est le seul cas
        // où la sauvegarde a le droit d'écrire sans décision préalable, et donc le seul
        // où il faut en poser une — sinon le dossier qu'on vient de remplir bloquerait
        // toutes les sauvegardes suivantes (« pause définitive en silence », re-revue
        // finale du 04/08). C'est cet appareil qui vient de créer ce contenu : la
        // décision ne fait qu'enregistrer ce qui est déjà vrai.
        //
        // `overwriteBackup` court-circuite CETTE lecture aussi, pas seulement l'écriture
        // de la décision ci-dessous : ce chemin pose déjà la sienne côté appelant
        // (`SafFolderSection.startFresh`, `BackupDecisionPrompt.onStartFresh`), donc le
        // résultat ne servirait à rien — et la porte de secours ne doit pas gagner un
        // nouveau mode d'échec (une erreur de LECTURE sur `hasBackup` ferait échouer une
        // écriture qui, elle, aurait réussi).
        const folderWasEmpty = overwriteBackup ? false : !(await hasBackup(storage))
        return { storage, folderWasEmpty }
      })
      if (pre.done) return pre.done
      const { folderWasEmpty } = pre
      const storage = yieldingStorage(pre.storage)

      const snapshot = await collectBackupData()
      await backupAll(storage, snapshot, { onProgress })
      // Les enregistrements encore en attente partent ICI, hors suppression : le bloc suivant
      // est sous `suppressAutoBackup`, et un enregistrement qui y tournerait (une vingtaine de
      // photos, plusieurs dizaines de secondes) avalerait les modifications de la base faites
      // pendant ce temps, jamais programmées pour la sauvegarde (cf. le commentaire
      // « SUPPRESSION EN DEUX MORCEAUX » ci-dessus).
      await runUrgentJobs()

      return await suppressAutoBackup(async () => {
        await setSetting('lastBackupAt', new Date().toISOString())

        // Fiche d'identité (depuis le 06/08/2026) — écrite EN DERNIER, exprès : sa date doit
        // être celle de CETTE écriture, pas celle du cycle précédent que porte
        // `reglages.json` (cf. l'en-tête de backup-manifest.js). Placée après
        // `backupAll`, elle est aussi hors d'atteinte de `reconcile`, qui ne balaie que
        // `Projets/` et `Patrons/`.
        //
        // `writeManifest` ne lève jamais et renvoie `false` en cas d'échec : une fiche
        // manquante ne doit pas faire échouer une sauvegarde qui a réussi. Elle sera
        // réécrite au cycle suivant ; entre-temps l'écran dira « origine inconnue »,
        // ce qui est exactement vrai. Le try/catch est une seconde ceinture, identique à
        // celle de `recordBackupDecision` ci-dessous : rien de ce qui suit une sauvegarde
        // réussie n'a le droit de la transformer en échec.
        //
        // Stockage NU (`pre.storage`), pas enveloppé : sous suppression, aucun enregistrement
        // ne doit prendre la main (cf. `runUrgentJobs` juste après `backupAll`).
        try {
          await writeManifest(pre.storage)
        } catch {
          // Rattrapé au prochain passage — cf. commentaire ci-dessus.
        }

        // ⚠️ Ne doit JAMAIS faire échouer une sauvegarde qui a réussi : `recordBackupDecision`
        // peut lever (base illisible) ou renvoyer `false` (dossier non identifiable) — dans
        // les deux cas, on continue. Le cas se rattrapera à la sauvegarde suivante (le
        // dossier ne sera plus vide, mais la ligne des Réglages et le bandeau prendront
        // le relais).
        if (folderWasEmpty) {
          try {
            await recordBackupDecision()
          } catch {
            // Rattrapé au prochain passage — cf. commentaire ci-dessus.
          }
        }

        return { ok: true }
      })
    } catch (e) {
      return { ok: false, error: e?.message || String(e) }
    }
  } finally {
    // Un enregistrement arrivé après la dernière opération du dossier n'a plus de point de
    // passage : il part ici, avant que `backupRunning` ne retombe (sinon il resterait en attente).
    // Le dernier contrôle de la file, la retombée du drapeau et le décompte sont dans le MÊME
    // segment synchrone : un enregistrement demandé entre les deux resterait sinon en file
    // pour toujours.
    do {
      await runUrgentJobs()
    } while (urgentJobs.length)
    backupRunning = false
    pendingBackups -= 1
  }
}
