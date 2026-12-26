// @vitest-environment jsdom
// tests/unit/suppliers-reprise.spec.js
// Reprise au lancement : les boutiques saisies sur les outils deviennent des fiches fournisseur.
import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { db } from '@/db/db'
import { runSuppliersReprise, detachDeadSupplierLinks } from '@/db/suppliers-reprise'
import { normalizeSupplierName } from '@/utils/supplier-name'

beforeEach(async () => {
  setActivePinia(createPinia())
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

async function seedTools() {
  const shops = ['Wollplatz', ' wollplatz', '', 'Laine & Co']
  for (const shop of shops) await db.tools.add({ type: 'circular', category: 'needle', shop })
}

describe('reprise des boutiques d\'outils', () => {
  it('crée un fournisseur par nom normalisé, lie les outils, laisse shop intact', async () => {
    await seedTools()
    expect(await runSuppliersReprise()).toBe(true)
    const suppliers = await db.suppliers.toArray()
    expect(suppliers).toHaveLength(2)
    const byName = Object.fromEntries(suppliers.map((s) => [normalizeSupplierName(s.name), s]))
    const tools = await db.tools.orderBy('id').toArray()
    expect(tools.map((t) => t.shop)).toEqual(['Wollplatz', ' wollplatz', '', 'Laine & Co'])
    expect(tools[0].supplierId).toBe(byName.wollplatz.id)
    expect(tools[1].supplierId).toBe(byName.wollplatz.id)
    expect(tools[2].supplierId).toBeUndefined()
    expect(tools[3].supplierId).toBe(byName['laine & co'].id)
  })

  it('un second appel ne change rien et rend false', async () => {
    await seedTools()
    await runSuppliersReprise()
    expect(await runSuppliersReprise()).toBe(false)
    expect(await db.suppliers.count()).toBe(2)
  })

  it('sans outil à boutique, rend false et ne crée rien', async () => {
    await db.tools.add({ type: 'circular', category: 'needle', shop: '' })
    expect(await runSuppliersReprise()).toBe(false)
    expect(await db.suppliers.count()).toBe(0)
  })
})

describe('suppression d\'un fournisseur et reprise du lancement', () => {
  it('un outil détaché garde son texte, n\'est pas relié et la fiche supprimée n\'est pas recréée', async () => {
    const { useSuppliersStore } = await import('@/stores/suppliers')
    const s = useSuppliersStore()
    const id = await s.add({ name: 'Wollplatz' })
    const toolId = await db.tools.add({ type: 'circular', category: 'needle', shop: 'Wollplatz', supplierId: id })
    await s.remove(id)
    expect(await runSuppliersReprise()).toBe(false)
    expect(await db.suppliers.count()).toBe(0)
    const t = await db.tools.get(toolId)
    expect(t.supplierId).toBeNull()
    expect(t.shop).toBe('Wollplatz')
  })

  it('un outil relié de nouveau perd la marque (normalizeTool) et la reprise le laisse relié', async () => {
    const { useSuppliersStore } = await import('@/stores/suppliers')
    const { useToolsStore } = await import('@/stores/tools')
    const s = useSuppliersStore()
    const id = await s.add({ name: 'Wollplatz' })
    const toolId = await db.tools.add({ type: 'circular', category: 'needle', shop: 'Wollplatz', supplierId: id })
    await s.remove(id)
    const again = await s.add({ name: 'Wollplatz' })
    await useToolsStore().update(toolId, { supplierId: again, shop: 'Wollplatz' })
    const t = await db.tools.get(toolId)
    expect(t.supplierId).toBe(again)
    expect(t.supplierDetached).toBeUndefined()
  })

  it('la marque survit à la sauvegarde (sérialisation puis lecture des outils)', async () => {
    const { serializeTools } = await import('@/backup/serialize')
    const { deserializeTools } = await import('@/backup/deserialize')
    const tool = { id: 1, type: 'circular', category: 'needle', shop: 'X', supplierId: null, supplierDetached: true, photos: [] }
    const { files } = serializeTools([tool])
    const json = JSON.parse(files.find((f) => f.path === 'outils.json').data)
    expect(json[0].supplierDetached).toBe(true)
    const back = deserializeTools(json, {}, [])
    expect(back[0].supplierDetached).toBe(true)
  })
})

const SUP = (name) => ({ name, address: '', phone: '', website: '', email: '', notes: '' })

describe('liens fournisseur morts', () => {
  it('reprise : laine et outil à id mort sont détachés, texte intact, aucun fournisseur créé', async () => {
    const yid = await db.yarns.add({ brand: 'A', supplierId: 42, supplierName: 'Disparu' })
    const tid = await db.tools.add({ type: 'circular', category: 'needle', shop: 'Disparu', supplierId: 42 })
    await runSuppliersReprise()
    expect(await db.suppliers.count()).toBe(0)
    expect(await db.yarns.get(yid)).toMatchObject({ supplierId: null, supplierName: 'Disparu', supplierDetached: true })
    expect(await db.tools.get(tid)).toMatchObject({ supplierId: null, shop: 'Disparu', supplierDetached: true })
  })

  it('ne touche pas aux liens vivants', async () => {
    const sid = await db.suppliers.add(SUP('Vivant'))
    const yid = await db.yarns.add({ brand: 'A', supplierId: sid, supplierName: 'Vivant' })
    expect(await detachDeadSupplierLinks()).toBe(0)
    expect((await db.yarns.get(yid)).supplierId).toBe(sid)
  })

  it('corbeille : une laine restaurée après suppression du fournisseur reste détachée, un nouveau fournisseur ne l\'adopte pas', async () => {
    const { useSuppliersStore } = await import('@/stores/suppliers')
    const { useTrashStore } = await import('@/stores/trash')
    const s = useSuppliersStore()
    const sid = await s.add({ name: 'Wollplatz' })
    const yid = await db.yarns.add({ brand: 'A', quantity: 1, supplierId: sid, supplierName: 'Wollplatz' })
    const trash = useTrashStore()
    const trashId = await trash.moveToTrash('yarn', yid)
    expect((await s.remove(sid)).detached.trashed).toBe(1)
    await trash.restore(trashId)
    expect(await db.yarns.get(yid)).toMatchObject({ supplierId: null, supplierName: 'Wollplatz', supplierDetached: true })
    const fresh = await s.add({ name: 'Autre boutique' })
    expect(fresh).toBeGreaterThan(sid)
    expect((await db.yarns.get(yid)).supplierId).toBeNull()
  })

  it('corbeille : restaurer un outil dont la fiche a disparu sans passer par remove le détache aussi', async () => {
    const { useTrashStore } = await import('@/stores/trash')
    const tid = await db.tools.add({ type: 'circular', category: 'needle', shop: 'Vieux', supplierId: 77 })
    const trash = useTrashStore()
    const trashId = await trash.moveToTrash('tool', tid)
    await trash.restore(trashId)
    expect(await db.tools.get(tid)).toMatchObject({ supplierId: null, shop: 'Vieux', supplierDetached: true })
  })

  it('restauration dont fournisseurs.json est illisible : les ids sans fiche sont détachés', async () => {
    const { readBackup, writeSnapshotToDb } = await import('@/backup/restore')
    const { MemoryBackupStorage } = await import('@/backup/memory-storage')
    const mem = new MemoryBackupStorage()
    await mem.writeFile('fournisseurs.json', '[{"id": 7, "name": ', { encoding: 'utf8' })
    await mem.writeFile('laines.json', JSON.stringify([{ id: 1, brand: 'Drops', quantity: 1, reservations: {}, consumed: {}, supplierId: 7, supplierName: 'Perdue' }]), { encoding: 'utf8' })
    await writeSnapshotToDb(await readBackup(mem))
    expect((await db.yarns.get(1)).supplierId).toBe(7) // avant la passe
    await detachDeadSupplierLinks()
    expect(await db.yarns.get(1)).toMatchObject({ supplierId: null, supplierName: 'Perdue', supplierDetached: true })
  })

  it('aller-retour de sauvegarde : supplierDetached survit pour une laine et un outil', async () => {
    const { collectBackupData } = await import('@/backup/collect')
    const { backupAll } = await import('@/backup/orchestrator')
    const { readBackup, writeSnapshotToDb } = await import('@/backup/restore')
    const { MemoryBackupStorage } = await import('@/backup/memory-storage')
    await db.yarns.add({ id: 1, brand: 'A', quantity: 1, reservations: {}, consumed: {}, supplierId: null, supplierName: 'X', supplierDetached: true })
    await db.tools.add({ id: 2, type: 'circular', category: 'needle', shop: 'X', supplierId: null, supplierDetached: true, photos: [] })
    const mem = new MemoryBackupStorage()
    await backupAll(mem, await collectBackupData())
    await Promise.all(db.tables.map((t) => t.clear()))
    await writeSnapshotToDb(await readBackup(mem))
    expect((await db.yarns.get(1)).supplierDetached).toBe(true)
    expect((await db.tools.get(2)).supplierDetached).toBe(true)
    expect(await runSuppliersReprise()).toBe(false)
    expect(await db.suppliers.count()).toBe(0)
  })

  it('installation neuve : aucun fournisseur créé, donc isDbRestorable() reste permissif', async () => {
    const { isDbRestorable } = await import('@/backup/restore-service')
    await runSuppliersReprise()
    expect(await db.suppliers.count()).toBe(0)
    expect(await isDbRestorable()).toBe(true)
  })
})
