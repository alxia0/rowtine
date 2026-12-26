// @vitest-environment jsdom
// Unitaire — événements du calendrier : `evenements.json` dans la sauvegarde et la restauration.
// Les événements sont saisis à la main et n'existent QUE dans la base : une sauvegarde sans ce
// fichier, ou avec un fichier illisible, ne doit ni lever ni vider une table déjà remplie.
import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { setActivePinia, createPinia } from 'pinia'
import { db } from '@/db/db'
import { serializeEvents, serializeProject, serializePattern } from '@/backup/serialize'
import { deserializeEvents } from '@/backup/deserialize'
import { collectBackupData } from '@/backup/collect'
import { readBackup, writeSnapshotToDb } from '@/backup/restore'
import { backupAll } from '@/backup/orchestrator'
import { buildManifest } from '@/backup/backup-manifest'
import { MemoryBackupStorage } from '@/backup/memory-storage'
import { useEventsStore } from '@/stores/events'
import { eventsByDay } from '@/utils/events'

const A = { id: 7, title: 'Voyage', note: 'train', startDay: '2026-08-01', endDay: '2026-08-10' }
const B = { id: 9, title: 'Déménagement', note: '', startDay: '2026-09-05', endDay: '2026-09-05' }

beforeEach(async () => {
  setActivePinia(createPinia())
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

async function saveToMemory() {
  const mem = new MemoryBackupStorage()
  await backupAll(mem, await collectBackupData())
  return mem
}

describe('evenements.json', () => {
  it('sérialise vers evenements.json et désérialise (absent = tableau vide)', () => {
    const file = serializeEvents([A])
    expect(file.path).toBe('evenements.json')
    expect(file.encoding).toBe('utf8')
    expect(JSON.parse(file.data)).toEqual([A])
    expect(deserializeEvents(null)).toEqual([])
    expect(deserializeEvents([B])).toEqual([B])
  })

  it('aller-retour : mêmes id et champs, et le store se recharge', async () => {
    await db.events.bulkPut([A, B])
    const mem = await saveToMemory()
    expect(await mem.exists('evenements.json')).toBe(true)

    const snap = await readBackup(mem)
    await Promise.all(db.tables.map((t) => t.clear()))
    await writeSnapshotToDb(snap)

    expect(await db.events.toArray()).toEqual([A, B])
    const store = useEventsStore()
    await store.load()
    expect(store.events.map((e) => e.id).sort()).toEqual([7, 9])
  })

  it('une sauvegarde SANS evenements.json ne vide pas la table présente et ne lève pas', async () => {
    await db.events.bulkPut([A, B])
    const mem = new MemoryBackupStorage()
    await mem.writeFile('laines.json', JSON.stringify([{ id: 1, brand: 'Drops', quantity: 1, reservations: {}, consumed: {} }]), { encoding: 'utf8' })
    const snap = await readBackup(mem)
    expect(snap.events).toBeUndefined()
    await expect(writeSnapshotToDb(snap)).resolves.not.toThrow()
    expect(await db.events.toArray()).toEqual([A, B])
    expect(await db.yarns.count()).toBe(1)
  })

  it('un evenements.json présent mais vide remplace (vide) la table', async () => {
    await db.events.bulkPut([A])
    const mem = new MemoryBackupStorage()
    await mem.writeFile('evenements.json', '[]', { encoding: 'utf8' })
    await writeSnapshotToDb(await readBackup(mem))
    expect(await db.events.count()).toBe(0)
  })

  it('un evenements.json illisible laisse la table intacte et consigne l’erreur', async () => {
    await db.events.bulkPut([A, B])
    const mem = new MemoryBackupStorage()
    await mem.writeFile('evenements.json', '[{"id": 7, "title": ', { encoding: 'utf8' })
    const snap = await readBackup(mem)
    expect(snap.errors?.some((e) => e.where === 'evenements.json')).toBe(true)
    expect(snap.events).toBeUndefined()
    await writeSnapshotToDb(snap)
    expect(await db.events.toArray()).toEqual([A, B])
  })

  it('le manifeste compte les événements', async () => {
    await db.events.bulkPut([A, B])
    expect((await buildManifest()).contenu.evenements).toBe(2)
  })

  it('un événement mal formé est restauré tel quel et ne fait pas lever eventsByDay', async () => {
    const bad = [
      { id: 1, title: 'ok', note: '', startDay: '2026-08-01', endDay: '2026-08-03' },
      { id: 2, title: 'jour faux', note: '', startDay: '2026-02-31', endDay: '2026-03-02' },
      { id: 3, title: 'ordre inversé', note: '', startDay: '2026-08-05', endDay: '2026-08-01' },
      { id: 4, title: 42, note: null, startDay: '2026-08-02', endDay: '2026-08-02' },
      { id: 5, title: 'sans jours' },
    ]
    const mem = new MemoryBackupStorage()
    await mem.writeFile('evenements.json', JSON.stringify(bad), { encoding: 'utf8' })
    await writeSnapshotToDb(await readBackup(mem))
    const rows = await db.events.toArray()
    expect(rows).toEqual(bad) // ni réécrits ni supprimés
    let out
    expect(() => { out = eventsByDay(rows, '2026-07-27', '2026-08-09') }).not.toThrow()
    expect(Object.values(out).flat().map((e) => e.id)).toEqual([1, 1, 4, 1])
    // Seul 1 et le titre numérique 4 passent validateEvent ; 2, 3 et 5 sont ignorés, sans lever.
    const store = useEventsStore()
    await expect(store.load()).resolves.not.toThrow()
  })
})

describe('les événements restent hors de l’export de projet et de la corbeille', () => {
  // L'application n'a AUCUN chemin d'export `.rowtine` (src/utils/zip-import.js ne fait que lire
  // une archive). On borne donc au niveau qui existe : les fonctions de sérialisation d'un projet
  // et d'un patron, seules productrices de ce format, ne produisent aucun fichier d'événement
  // même quand la table est remplie, et ne lisent jamais `db.events`.
  it('serializeProject et serializePattern ne produisent aucun événement', async () => {
    await db.events.bulkPut([A, B])
    const project = { id: 1, name: 'Écharpe', photos: [] }
    const files = [
      ...serializeProject(project, { sections: [], counters: [], sessions: [], diagrams: [] }).files,
      ...serializePattern({ id: 2, name: 'Patron', pdf: null }).files,
    ]
    expect(files.length).toBeGreaterThan(0)
    for (const f of files) {
      expect(f.path).not.toMatch(/evenements/)
      expect(String(f.data)).not.toContain('Voyage')
      expect(String(f.data)).not.toContain('Déménagement')
    }
  })

  it('ni le code d’import/export de projet ni la corbeille ne touchent à events', () => {
    for (const path of ['src/utils/zip-import.js', 'src/stores/trash.js']) {
      expect(readFileSync(path, 'utf8')).not.toMatch(/db\.events|useEventsStore|evenements/)
    }
    const ser = readFileSync('src/backup/serialize.js', 'utf8')
    expect(ser.match(/db\.events/g)).toBeNull()
  })
})
