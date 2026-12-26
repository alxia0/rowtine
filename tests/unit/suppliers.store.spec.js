// @vitest-environment jsdom
// tests/unit/suppliers.store.spec.js
import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { db } from '@/db/db'
import { useSuppliersStore } from '@/stores/suppliers'
import { normalizeSupplierName, emptySupplier } from '@/utils/supplier-name'

beforeEach(async () => {
  setActivePinia(createPinia())
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('normalizeSupplierName', () => {
  it('trim, espaces réduits, minuscules, sans accents', () => {
    expect(normalizeSupplierName('  La   Droguerie  ')).toBe('la droguerie')
    expect(normalizeSupplierName('Éco Laine')).toBe('eco laine')
    expect(normalizeSupplierName(null)).toBe('')
  })
})

describe('emptySupplier', () => {
  it('six champs en chaînes vides', () => {
    expect(emptySupplier()).toEqual({ name: '', address: '', phone: '', website: '', email: '', notes: '' })
  })
})

describe('store fournisseurs', () => {
  it('ensureByName retrouve le même fournisseur malgré casse et espaces', async () => {
    const s = useSuppliersStore()
    const a = await s.ensureByName('Wollplatz')
    const b = await s.ensureByName('  WOLLPLATZ ')
    expect(b).toBe(a)
    expect(await db.suppliers.count()).toBe(1)
    expect((await db.suppliers.get(a)).name).toBe('Wollplatz')
  })

  it('ensureByName(\'\') lève et ne crée aucun fournisseur', async () => {
    const s = useSuppliersStore()
    await expect(s.ensureByName('')).rejects.toThrow()
    await expect(s.ensureByName('   ')).rejects.toThrow()
    expect(await db.suppliers.count()).toBe(0)
  })

  it('le tri ne lève pas si une ligne restaurée n\'a pas de nom', async () => {
    await db.suppliers.add({ address: 'x' })
    await db.suppliers.add({ name: 'Alpaga' })
    const s = useSuppliersStore()
    await expect(s.load()).resolves.not.toThrow()
    expect(s.suppliers).toHaveLength(2)
  })

  it('load trie par nom sans tenir compte de la casse', async () => {
    const s = useSuppliersStore()
    await s.add({ name: 'zèbre' })
    await s.add({ name: 'Alpaga' })
    await s.add({ name: 'brebis' })
    await s.load()
    expect(s.loaded).toBe(true)
    expect(s.suppliers.map((x) => x.name)).toEqual(['Alpaga', 'brebis', 'zèbre'])
  })

  it('add refuse un nom vide, update modifie, remove supprime, findByName trouve', async () => {
    const s = useSuppliersStore()
    await expect(s.add({ name: '   ' })).rejects.toThrow()
    const id = await s.add({ name: 'Mercerie', phone: '01' })
    expect(s.findByName('mercerie').id).toBe(id)
    await s.update(id, { name: 'Mercerie du Nord' })
    expect(s.findByName('Mercerie du nord').phone).toBe('01')
    await expect(s.update(id, { name: '' })).rejects.toThrow()
    await s.remove(id)
    expect(s.suppliers).toHaveLength(0)
  })
})

async function seedLinked() {
  const s = useSuppliersStore()
  const id = await s.add({ name: 'Wollplatz' })
  for (let i = 0; i < 3; i++) await db.yarns.add({ brand: 'Y' + i, supplierId: id, supplierName: 'Wollplatz' })
  for (let i = 0; i < 2; i++) await db.tools.add({ type: 'circular', category: 'needle', shop: 'Wollplatz', supplierId: id })
  return { s, id }
}

describe('store fournisseurs : renommer, supprimer, usage', () => {
  it('usage compte les laines et outils liés', async () => {
    const { s, id } = await seedLinked()
    expect(await s.usage(id)).toEqual({ yarns: 3, tools: 2, trashed: 0 })
    expect((await s.usageAll())[id]).toEqual({ yarns: 3, tools: 2 })
  })

  it('remove détache 3 laines et 2 outils, garde les noms, rend les décomptes', async () => {
    const { s, id } = await seedLinked()
    const res = await s.remove(id)
    expect(res).toEqual({ detached: { yarns: 3, tools: 2, trashed: 0 } })
    expect(await db.suppliers.count()).toBe(0)
    for (const y of await db.yarns.toArray()) {
      expect(y.supplierId).toBeNull()
      expect(y.supplierName).toBe('Wollplatz')
    }
    for (const t of await db.tools.toArray()) {
      expect(t.supplierId).toBeNull()
      expect(t.shop).toBe('Wollplatz')
      expect(t.supplierDetached).toBe(true)
    }
  })

  it('rename propage le nouveau nom aux 5 éléments liés', async () => {
    const { s, id } = await seedLinked()
    expect(await s.rename(id, '  Wollplatz NL ')).toEqual({ ok: true })
    expect((await db.suppliers.get(id)).name).toBe('Wollplatz NL')
    expect(s.suppliers[0].name).toBe('Wollplatz NL')
    for (const y of await db.yarns.toArray()) expect(y.supplierName).toBe('Wollplatz NL')
    for (const t of await db.tools.toArray()) expect(t.shop).toBe('Wollplatz NL')
  })

  it('rename vers le nom d\'un autre fournisseur est refusé et ne change rien', async () => {
    const { s, id } = await seedLinked()
    await s.add({ name: 'Mercerie' })
    expect(await s.rename(id, ' MERCERIE ')).toEqual({ ok: false, reason: 'taken' })
    expect((await db.suppliers.get(id)).name).toBe('Wollplatz')
    for (const t of await db.tools.toArray()) expect(t.shop).toBe('Wollplatz')
  })

  it('rename ne touche pas aux éléments d\'un autre fournisseur et accepte un changement de casse du même', async () => {
    const { s, id } = await seedLinked()
    const other = await s.add({ name: 'Autre' })
    await db.tools.add({ type: 'circular', category: 'needle', shop: 'Autre', supplierId: other })
    expect(await s.rename(id, 'WOLLPLATZ')).toEqual({ ok: true })
    expect((await db.tools.toArray()).filter((t) => t.shop === 'Autre')).toHaveLength(1)
  })

  it('rename refuse un nom vide', async () => {
    const { s, id } = await seedLinked()
    await expect(s.rename(id, '  ')).rejects.toThrow()
  })
})
