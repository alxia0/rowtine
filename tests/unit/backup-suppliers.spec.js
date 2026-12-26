// @vitest-environment jsdom
// Unitaire — fournisseurs : `fournisseurs.json` dans la sauvegarde et la restauration.
// Le dossier des fournisseurs n'existe QUE dans la base. Une sauvegarde ANTÉRIEURE au lot
// n'a pas ce fichier : sa restauration ne doit ni lever ni vider une table déjà remplie.
import { describe, it, expect, beforeEach } from 'vitest'
import { db } from '@/db/db'
import { serializeSuppliers } from '@/backup/serialize'
import { deserializeSuppliers } from '@/backup/deserialize'
import { collectBackupData } from '@/backup/collect'
import { readBackup, writeSnapshotToDb } from '@/backup/restore'
import { backupAll } from '@/backup/orchestrator'
import { buildManifest } from '@/backup/backup-manifest'
import { MemoryBackupStorage } from '@/backup/memory-storage'

const A = { id: 7, name: 'Laines & Co', address: '1 rue X', phone: '0102', website: 'https://a.example', email: 'a@a.example', notes: 'n1' }
const B = { id: 9, name: 'Mercerie B', address: '', phone: '', website: '', email: '', notes: '' }

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

async function saveToMemory() {
  const mem = new MemoryBackupStorage()
  await backupAll(mem, await collectBackupData())
  return mem
}

describe('fournisseurs.json', () => {
  it('sérialise vers fournisseurs.json et désérialise (absent = tableau vide)', () => {
    const file = serializeSuppliers([A])
    expect(file.path).toBe('fournisseurs.json')
    expect(file.encoding).toBe('utf8')
    expect(JSON.parse(file.data)).toEqual([A])
    expect(deserializeSuppliers(null)).toEqual([])
    expect(deserializeSuppliers([B])).toEqual([B])
  })

  it('aller-retour : mêmes id et champs, et supplierId des laines et outils survit', async () => {
    await db.suppliers.bulkPut([A, B])
    await db.yarns.add({ id: 1, brand: 'Drops', quantity: 1, supplierId: 7, reservations: {}, consumed: {} })
    await db.tools.add({ id: 2, name: 'Aiguille', supplierId: 9, photos: [] })
    const mem = await saveToMemory()
    expect(await mem.exists('fournisseurs.json')).toBe(true)

    const snap = await readBackup(mem)
    await Promise.all(db.tables.map((t) => t.clear()))
    await writeSnapshotToDb(snap)

    expect(await db.suppliers.toArray()).toEqual([A, B])
    expect((await db.yarns.get(1)).supplierId).toBe(7)
    expect((await db.tools.get(2)).supplierId).toBe(9)
  })

  it('une sauvegarde SANS fournisseurs.json ne vide pas la table présente et ne lève pas', async () => {
    await db.suppliers.bulkPut([A, B])
    const mem = new MemoryBackupStorage()
    await mem.writeFile('laines.json', JSON.stringify([{ id: 1, brand: 'Drops', quantity: 1, reservations: {}, consumed: {} }]), { encoding: 'utf8' })
    const snap = await readBackup(mem)
    await expect(writeSnapshotToDb(snap)).resolves.not.toThrow()
    expect(await db.suppliers.toArray()).toEqual([A, B])
    expect(await db.yarns.count()).toBe(1)
  })

  it('un fournisseurs.json présent mais vide remplace (vide) la table', async () => {
    await db.suppliers.bulkPut([A])
    const mem = new MemoryBackupStorage()
    await mem.writeFile('fournisseurs.json', '[]', { encoding: 'utf8' })
    await writeSnapshotToDb(await readBackup(mem))
    expect(await db.suppliers.count()).toBe(0)
  })

  it('un fournisseurs.json illisible laisse la table intacte et consigne l’erreur', async () => {
    await db.suppliers.bulkPut([A, B])
    const mem = new MemoryBackupStorage()
    await mem.writeFile('fournisseurs.json', '[{"id": 7, "name": ', { encoding: 'utf8' })
    const snap = await readBackup(mem)
    expect(snap.errors?.some((e) => e.where === 'fournisseurs.json')).toBe(true)
    expect(snap.suppliers).toBeUndefined()
    await writeSnapshotToDb(snap)
    expect(await db.suppliers.toArray()).toEqual([A, B])
  })

  it('le manifeste compte les fournisseurs', async () => {
    await db.suppliers.bulkPut([A, B])
    expect((await buildManifest()).contenu.fournisseurs).toBe(2)
  })
})
