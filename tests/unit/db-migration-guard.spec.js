// @vitest-environment jsdom
// tests/unit/db-migration-guard.spec.js
// Filet de sécurité de l'unique déclaration de schéma (cf. src/db/db.js). La question
// qu'il posait jusqu'au 13/08/2026 — « une base v1 monte-t-elle vers le schéma courant ? »
// — n'a plus d'objet : le fichier déclare la `db.version(1)` fusionnée (onze tables) puis, depuis
// le 14/11/2026, une `db.version(2)` ajoutant `tools`, puis le 22/12/2026 une `db.version(3)` (`suppliers`) et une
// `db.version(4)` (`events`) : quatorze tables au total.
//
// LA QUESTION QUI LA REMPLACE, et qui est la seule qui compte au moment du ménage pré-1.0 :
// UNE BASE ÉCRITE PAR L'APK ACTUELLEMENT INSTALLÉ S'OUVRE-T-ELLE AVEC CE CODE ?
// L'APK installé sur les deux appareils de la maison a construit sa base par paliers
// v1 → v2 → v3, donc à la version 30 côté IndexedDB (Dexie multiplie par 10). Le code
// déclarait 10 (v1 fusionnée), puis 20 (`tools`), 30 (`suppliers`) et déclare 40 depuis `events` (v4).
// Depuis la v4, cette base à 30 est PLUS ANCIENNE que le code : elle monte réellement à 40 (avant
// la v4, à 30 contre un code à 30, Dexie la rouvrait à 31 et le garde-fou parlait). Ce test exerce
// l'ouverture de bout en bout contre le VRAI singleton `db` du dépôt — jamais contre une copie du
// schéma — et vérifie que le garde-fou reste MUET quand la base est plus ancienne que le code.
//
// ⚠️ Ce que ce fichier vérifie N'EST PAS que « tout va bien » : la phase 1 a mesuré, et le
// Pixel 7 a confirmé, qu'un code déclarant MOINS DE TABLES que la base voit ces tables
// disparaître EN SILENCE et bloque toute sauvegarde automatique sans un mot. Le code
// déclare les quatorze tables, donc aucune ne manque — mais c'est un fait à MESURER, pas à
// déduire : les assertions ci-dessous le vérifient une par une, y compris la collecte de
// sauvegarde réelle (`collectBackupData`), qui est ce qui s'arrêtait entièrement.
//
// Doit être le seul test du fichier : il détruit et recrée la base « rowtine ».
import { describe, it, expect, afterEach } from 'vitest'
import Dexie from 'dexie'
import { db } from '@/db/db'
import { collectBackupData } from '@/backup/collect'
import { checkVersionGuardOnStartup, versionGuardState } from '@/db/version-guard'

// Schémas HISTORIQUES, tels que src/db/db.js les déclarait en trois versions avant la
// fusion du 13/08/2026 — recopiés VOLONTAIREMENT (et non importés) : ils décrivent l'état
// figé d'une base déjà écrite sur un appareil, qui ne doit pas suivre les évolutions
// futures du module. Le schéma COURANT, lui, n'est jamais recopié ici : il arrive par
// l'import de `@/db/db` ci-dessus.
const SCHEMA_V1 = {
  projects: '++id, name, technique, status, startedAt, finishedAt',
  yarns: '++id, brand, weight, reservedFor',
  patterns: '++id, name, type, category',
  sections: '++id, projectId, patternId, state, order',
  diagrams: '++id, projectId, patternId, sectionId',
  counters: '++id, projectId, name',
  sessions: '++id, projectId, sectionId, date',
  settings: 'key',
  trash: '++id, type, deletedAt',
}
const SCHEMA_V2 = { purchases: '++id, yarnId, date' }
const SCHEMA_V3 = { activeDays: 'day' }

afterEach(() => {
  versionGuardState.triggered = false
})

describe("base écrite par l'APK installé (paliers v1→v2→v3, version 30) ouverte par le code courant (version 40)", () => {
  it('ouvre sans erreur, garde les quatorze tables visibles et leurs données, sauvegarde comprise', async () => {
    // 1. La base de l'appareil : construite par paliers, comme l'a fait l'APK installé.
    db.close()
    await Dexie.delete('rowtine')

    const appareil = new Dexie('rowtine')
    appareil.version(1).stores(SCHEMA_V1)
    appareil.version(2).stores(SCHEMA_V2)
    appareil.version(3).stores(SCHEMA_V3)
    await appareil.open()
    expect(appareil.verno).toBe(3)
    // Prémisse du test : la base est RÉELLEMENT à 30 côté IndexedDB. Sans elle, tout ce
    // qui suit pourrait passer contre une base neuve et ne rien prouver.
    expect(appareil.backendDB().version).toBe(30)

    const projectId = await appareil.projects.add({
      name: 'Pull marin',
      technique: 'knitting',
      status: 'wip',
      startedAt: '2026-01-05',
    })
    const yarnId = await appareil.yarns.add({
      brand: 'Drops',
      colorName: 'Bleu nuit',
      weight: 'DK',
      quantity: 6,
      price: '4,90',
    })
    const patternId = await appareil.patterns.add({
      name: 'Écharpe torsadée',
      type: 'knitting',
      category: 'accessoire',
      sections: [{ name: 'Corps', instructions: 'Rg 1\nRg 2' }],
    })
    await appareil.sections.add({ projectId, patternId, state: 'todo', order: 0 })
    await appareil.settings.put({ key: 'currency', value: 'EUR' })
    const purchaseId = await appareil.purchases.add({ yarnId, kind: 'buy', quantity: 6, unitPrice: '4,90' })
    await appareil.activeDays.put({ day: '2026-08-11' })
    appareil.close()

    // 2. Le nouveau code ouvre cette base — le singleton réel du dépôt, celui que l'app
    // utilise au lancement. Aucune erreur ne doit remonter.
    let erreur = null
    try {
      await db.open()
    } catch (e) {
      erreur = e
    }
    expect(erreur).toBeNull()
    // Le code déclare la v1 fusionnée, la v2 (`tools`, 14/11/2026), la v3 (`suppliers`) puis la v4
    // (`events`, ces deux-là du 22/12/2026) : 40 côté IndexedDB, un cran AU-DESSUS de cette base
    // de paliers (30), qui ne porte ni `tools`, ni `suppliers`, ni `events`.
    expect(db.verno).toBe(4)

    // 3. Le fait que la phase 1 a rendu dangereux : une table déclarée en moins devient
    // INVISIBLE en silence. Les quatorze doivent être là, comme PROPRIÉTÉS (c'est par la
    // propriété que tout le code applicatif y accède, `db.purchases.toArray()` etc. —
    // `db.table('x')`, lui, lève proprement, ce qui n'est PAS le chemin réel).
    const attendues = [
      'projects', 'yarns', 'patterns', 'sections', 'diagrams', 'counters',
      'sessions', 'settings', 'trash', 'purchases', 'activeDays', 'tools', 'suppliers', 'events',
    ]
    for (const nom of attendues) {
      expect(db[nom], `table ${nom} invisible au code : elle disparaîtrait en silence`).toBeDefined()
    }
    expect(db.tables.map((t) => t.name).sort()).toEqual([...attendues].sort())

    // 4. Les données écrites par l'APK installé sont intactes et lisibles.
    expect(await db.projects.get(projectId)).toMatchObject({
      name: 'Pull marin',
      technique: 'knitting',
      status: 'wip',
      startedAt: '2026-01-05',
    })
    expect(await db.yarns.get(yarnId)).toMatchObject({
      brand: 'Drops',
      colorName: 'Bleu nuit',
      weight: 'DK',
      quantity: 6,
      price: '4,90',
    })
    const pattern = await db.patterns.get(patternId)
    expect(pattern).toMatchObject({ name: 'Écharpe torsadée', type: 'knitting', category: 'accessoire' })
    expect(pattern.sections).toEqual([{ name: 'Corps', instructions: 'Rg 1\nRg 2' }])
    expect(await db.sections.count()).toBe(1)
    expect((await db.settings.get('currency')).value).toBe('EUR')
    expect((await db.purchases.get(purchaseId)).yarnId).toBe(yarnId)
    expect((await db.activeDays.get('2026-08-11')).day).toBe('2026-08-11')

    // 5. L'écriture fonctionne encore, sur les deux tables ex-v2/v3 comme sur les autres,
    // et les requêtes INDEXÉES aussi (un index perdu se verrait ici).
    const nouvelAchat = await db.purchases.add({ yarnId, kind: 'buy', quantity: 2, unitPrice: '5,10' })
    expect(await db.purchases.where('yarnId').equals(yarnId).count()).toBe(2)
    await db.activeDays.put({ day: '2026-08-13' })
    await db.activeDays.put({ day: '2026-08-13' }) // clé primaire = le jour ⇒ idempotent
    expect(await db.activeDays.count()).toBe(2)
    expect(await db.yarns.where('brand').equals('Drops').count()).toBe(1)
    await db.purchases.delete(nouvelAchat)

    // 6. LA SAUVEGARDE AUTOMATIQUE — ce qui s'arrêtait ENTIÈREMENT et sans un mot dans le
    // scénario mesuré en phase 1 (`collect.js` nomme chaque table une par une : une seule
    // manquante fait rejeter toute la collecte, aucun fichier n'est réécrit, et la seule
    // trace est la date des Réglages qui cesse d'avancer). Ici, la collecte RÉELLE doit
    // rendre un snapshot COMPLET, achats et jours actifs compris.
    const snapshot = await collectBackupData()
    expect(snapshot.purchases).toHaveLength(1)
    expect(snapshot.purchases[0].id).toBe(purchaseId)
    expect(snapshot.activeDays.map((j) => j.day).sort()).toEqual(['2026-08-11', '2026-08-13'])
    expect(snapshot.yarns).toHaveLength(1)
    expect(snapshot.projects).toHaveLength(1)

    // 7. La base à 30 est plus ANCIENNE que le code (40) : elle MONTE par la mise à niveau normale
    // de Dexie, qui crée les magasins manquants. Le numéro réel est donc 40, et le garde-fou de
    // démarrage ne doit PAS se déclencher : il ne parle que d'une base plus récente que le code
    // (cas couvert par version-guard.spec.js, base à `expectedIndexedDbVersion() + 10`).
    expect(db.backendDB().version).toBe(40)
    // Les magasins RÉELS d'IndexedDB (pas seulement les propriétés déclarées) ont été créés.
    const magasins = Array.from(db.backendDB().objectStoreNames)
    expect(magasins).toEqual(expect.arrayContaining(['tools', 'suppliers', 'events']))
    versionGuardState.triggered = false
    await checkVersionGuardOnStartup()
    expect(
      versionGuardState.triggered,
      'base 40 contre un code en 40 : rien à signaler, le garde-fou reste muet',
    ).toBe(false)

    db.close()
    await Dexie.delete('rowtine')
  })
})
