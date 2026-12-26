// @vitest-environment jsdom
// tests/unit/purchases.store.spec.js
// Unitaire — registre d'achats : CRUD, tri, orphelinage. La table `purchases` doit exister
// (déclarée dans la `db.version(1)` fusionnée de src/db/db.js depuis le 13/08/2026,
// ex-version 2) : ce fichier échoue au premier `db.purchases` si elle manque.
import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import Dexie from 'dexie'
import { db } from '@/db/db'
import { usePurchasesStore } from '@/stores/purchases'

beforeEach(async () => {
  setActivePinia(createPinia())
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('store purchases', () => {
  it('ajoute une ligne avec les défauts (achat, 1 pelote)', async () => {
    const store = usePurchasesStore()
    await store.add({ yarnId: 3, yarnLabel: 'Drops · Baby Merino' })
    expect(store.purchases).toHaveLength(1)
    expect(store.purchases[0]).toMatchObject({ yarnId: 3, kind: 'buy', quantity: 1, reconstructed: false })
  })

  it('forYarn ne rend que les lignes de cette laine, plus récente d’abord', async () => {
    const store = usePurchasesStore()
    await store.add({ yarnId: 1, date: '2026-01-10', quantity: 2 })
    await store.add({ yarnId: 1, date: '2026-05-04', quantity: 5 })
    await store.add({ yarnId: 2, date: '2026-03-03', quantity: 9 })
    expect(store.forYarn(1).map((l) => l.quantity)).toEqual([5, 2])
  })

  it('une ligne sans date passe APRÈS les lignes datées', async () => {
    const store = usePurchasesStore()
    await store.add({ yarnId: 1, date: '', quantity: 7 })
    await store.add({ yarnId: 1, date: '2020-01-01', quantity: 4 })
    expect(store.forYarn(1).map((l) => l.quantity)).toEqual([4, 7])
  })

  it('remove renvoie la ligne, restore la remet avec le même id', async () => {
    const store = usePurchasesStore()
    const id = await store.add({ yarnId: 1, quantity: 3, unitPrice: '4' })
    const removed = await store.remove(id)
    expect(store.purchases).toHaveLength(0)
    expect(removed).toMatchObject({ id, quantity: 3 })
    await store.restore(removed)
    expect(store.purchases[0].id).toBe(id)
  })

  it('orphanYarn coupe le lien SANS supprimer la ligne ni son libellé', async () => {
    const store = usePurchasesStore()
    await store.add({ yarnId: 8, yarnLabel: 'Katia · Merino', quantity: 2, unitPrice: '6' })
    await store.add({ yarnId: 9, yarnLabel: 'Phildar', quantity: 1, unitPrice: '3' })
    await store.orphanYarn(8)
    const orphan = store.purchases.find((l) => l.yarnLabel === 'Katia · Merino')
    expect(orphan.yarnId).toBeNull()
    expect(orphan.quantity).toBe(2)
    expect(store.purchases.find((l) => l.yarnLabel === 'Phildar').yarnId).toBe(9)
  })

  // Constat de revue 1 : `orphanYarn` coerce en Number avant sa requête Dexie,
  // `forYarn` doit faire pareil — sinon un appelant qui transmet l'id sous forme de
  // chaîne (paramètre de route non converti) obtient un tableau vide EN SILENCE.
  it('forYarn retrouve les mêmes lignes que l’identifiant soit un nombre ou une chaîne', async () => {
    const store = usePurchasesStore()
    await store.add({ yarnId: 5, date: '2026-02-02', quantity: 2 })
    await store.add({ yarnId: 5, date: '2026-06-06', quantity: 6 })
    await store.add({ yarnId: 6, date: '2026-04-04', quantity: 9 })
    expect(store.forYarn('5').map((l) => l.quantity)).toEqual(store.forYarn(5).map((l) => l.quantity))
    expect(store.forYarn('5').map((l) => l.quantity)).toEqual([6, 2])
  })

  // forYarn(null) ne doit ramener NI les lignes d'id 0 (Number(null) === 0) NI les
  // lignes orphelines (yarnId === null) : sans identifiant valable, la réponse est
  // délibérément vide (cf. commentaire dans src/stores/purchases.js).
  it('forYarn(null) rend un tableau vide, ne confond pas avec l’id 0 ni les lignes orphelines', async () => {
    const store = usePurchasesStore()
    await store.add({ yarnId: 0, quantity: 1 })
    await store.add({ yarnId: 7, yarnLabel: 'Orpheline', quantity: 2 })
    await store.orphanYarn(7)
    expect(store.forYarn(null)).toEqual([])
    expect(store.forYarn(undefined)).toEqual([])
  })

  // Constat de revue 2 : `update` n'est exercé par aucun test existant, alors
  // qu'il fait partie de l'API consommée verbatim par les tâches suivantes.
  it('update modifie les champs donnés SANS toucher les autres champs de la ligne', async () => {
    const store = usePurchasesStore()
    const id = await store.add({ yarnId: 4, yarnLabel: 'Rico Design', quantity: 3, unitPrice: '4', date: '2026-01-01' })
    await store.update(id, { unitPrice: '7,50', date: '2026-07-31' })
    const line = store.purchases.find((l) => l.id === id)
    expect(line).toMatchObject({
      id,
      yarnId: 4,
      yarnLabel: 'Rico Design',
      quantity: 3,
      unitPrice: '7,50',
      date: '2026-07-31',
    })
  })

  // Base PEUPLÉE, fermée puis rouverte : la situation réelle d'un redémarrage de l'app.
  // (Écrit du temps où le schéma montait en v2 — depuis la fusion du 13/08/2026, il n'y a
  // plus qu'une version, et c'est le test suivant qui exerce une base incomplète.)
  it('une base peuplée survit à une fermeture puis réouverture', async () => {
    await db.projects.add({ id: 1, name: 'Pull bleu', technique: 'knitting', status: 'wip' })
    await db.yarns.add({ id: 1, brand: 'Drops', colorName: 'Bleu', quantity: 4, price: '5,50', consumed: {} })
    await db.sections.add({ id: 1, projectId: 1, order: 0, state: 'todo' })
    await db.settings.put({ key: 'currency', value: 'EUR' })

    db.close()
    await db.open() // réouverture par la déclaration unique du dépôt

    expect(Array.from(db.backendDB().objectStoreNames)).toEqual(expect.arrayContaining(['purchases', 'activeDays', 'tools', 'suppliers', 'events']))
    expect(await db.projects.count()).toBe(1)
    expect((await db.yarns.get(1)).price).toBe('5,50')
    expect(await db.sections.count()).toBe(1)
    await db.purchases.add({ yarnId: 1, kind: 'buy', quantity: 4, unitPrice: '5,50', currency: 'EUR' })
    expect(await db.purchases.count()).toBe(1)
  })

  // Le test précédent rouvre une base que le singleton `db` a créée lui-même, avec les
  // douze tables : il ne prouve donc que « la base survit à un close/reopen ». Celui-ci
  // construit une base ne portant QUE les neuf tables d'origine (ce que l'app écrivait
  // avant les travaux sur le budget laine), la ferme, puis la rouvre avec le schéma courant du dépôt.
  // ⚠️ src/db/db.js déclare la v1 fusionnée (13/08/2026) puis la v2 (`tools`, 14/11/2026) :
  // la base à 10 construite ici MONTE donc réellement à 20 à l'ouverture (assertions plus
  // bas). Ce que ce test prouve — mesuré, pas supposé — c'est que les tables manquantes
  // (`purchases`, `activeDays`, `tools`, `suppliers`, `events`) apparaissent et que rien de ce qui existait n'est
  // perdu.
  // Doit être le DERNIER test du fichier : il détruit et recrée la base « rowtine ».
  it("une base ne portant que les neuf tables d'origine gagne purchases sans rien perdre", async () => {
    db.close()
    await Dexie.delete('rowtine') // la base ouverte par beforeEach est DÉJÀ en v2

    const ancienne = new Dexie('rowtine')
    ancienne.version(1).stores({
      projects: '++id, name, technique, status, startedAt, finishedAt',
      yarns: '++id, brand, weight, reservedFor',
      patterns: '++id, name, type, category',
      sections: '++id, projectId, patternId, state, order',
      diagrams: '++id, projectId, patternId, sectionId',
      counters: '++id, projectId, name',
      sessions: '++id, projectId, sectionId, date',
      settings: 'key',
      trash: '++id, type, deletedAt',
    })
    await ancienne.open()
    expect(ancienne.verno).toBe(1)
    expect(ancienne.tables.map((t) => t.name)).not.toContain('purchases')
    await ancienne.projects.add({ id: 1, name: 'Pull bleu', technique: 'knitting', status: 'wip' })
    await ancienne.yarns.add({ id: 1, brand: 'Drops', colorName: 'Bleu', quantity: 4, price: '5,50', consumed: {} })
    await ancienne.sections.add({ id: 1, projectId: 1, order: 0, state: 'todo' })
    await ancienne.settings.put({ key: 'currency', value: 'EUR' })
    ancienne.close()

    await db.open() // lancement après mise à jour, avec la déclaration unique du dépôt
    expect(db.verno).toBe(4) // v1 fusionnée (ménage pré-1.0), v2 (tools, 14/11/2026), v3 (suppliers) et v4 (events, 22/12/2026)
    // ⚠️ Depuis `tools` (14/11/2026), le code déclare la v4 (40 côté IndexedDB ; 20 avant `suppliers`, 30 avant `events`, tous deux du 22/12/2026) : la base
    // à 10 MONTE donc réellement, `onupgradeneeded` se déclenche et crée les tables
    // manquantes (`purchases`, `activeDays`, `tools`, `suppliers`, `events`) sans passer par le rattrapage de
    // Dexie. Avant, avec une seule version déclarée, le numéro ne montait pas et Dexie
    // rouvrait lui-même au numéro natif suivant (11, mesuré le 13/08/2026). Mesuré sous
    // fake-indexeddb seulement, jamais sur une WebView.
    expect(db.backendDB().version).toBe(40)
    expect(await db.projects.count()).toBe(1)
    expect((await db.yarns.get(1)).price).toBe('5,50')
    expect(await db.sections.count()).toBe(1)
    expect((await db.settings.get('currency')).value).toBe('EUR')
    await db.purchases.add({ yarnId: 1, kind: 'buy', quantity: 4, unitPrice: '5,50', currency: 'EUR' })
    expect(await db.purchases.count()).toBe(1)
  })
})
