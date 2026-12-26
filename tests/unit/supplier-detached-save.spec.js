// @vitest-environment jsdom
// Un élément détaché (fiche fournisseur supprimée) reste détaché quand on enregistre autre chose.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createTestingPinia } from '@pinia/testing'
import { setActivePinia } from 'pinia'
import { db } from '@/db/db'
import { useSuppliersStore } from '@/stores/suppliers'
import { runSuppliersReprise } from '@/db/suppliers-reprise'
import { serializeYarns } from '@/backup/serialize'
import ToolEditView from '@/views/ToolEditView.vue'
import YarnEditView from '@/views/YarnEditView.vue'
import { createTestI18n, createTestRouter } from './helpers/i18n-router'

const i18n = createTestI18n()
const stubs = { AppIcon: true, YarnWeightHelp: true, ColorPickerDialog: true, YarnPurchases: true }
const blank = { component: { template: '<div />' } }

async function mountForm(View, name, params) {
  const router = createTestRouter([
    { path: '/tools/:id', name: 'tool', ...blank },
    { path: '/tools/:id/edit', name: 'tool-edit', component: ToolEditView },
    { path: '/stash/:id', name: 'stash-item', ...blank },
    { path: '/stash/:id/edit', name: 'stash-edit', component: YarnEditView },
  ])
  await router.push({ name, params })
  await router.isReady()
  const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false })
  setActivePinia(pinia)
  const w = mount(View, { global: { plugins: [pinia, i18n, router], stubs } })
  await flushPromises()
  await flushPromises()
  return { w, router, pinia }
}

// Crée un fournisseur lié à un outil et à une laine, puis le supprime (détache).
async function detachedPair() {
  const sid = await db.suppliers.add({ name: 'Wollplatz', address: '', phone: '', website: '', email: '', notes: '' })
  const tid = await db.tools.add({ type: 'circular', category: 'needle', sizeMm: 4, shop: 'Wollplatz', supplierId: sid, notes: '' })
  const yid = await db.yarns.add({ brand: 'Drops', colorName: 'Bleu', quantity: 1, supplierId: sid, supplierName: 'Wollplatz', notes: '' })
  setActivePinia(createTestingPinia({ createSpy: vi.fn, stubActions: false }))
  await useSuppliersStore().remove(sid)
  return { sid, tid, yid }
}

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('outil détaché', () => {
  it('modifier seulement les notes : aucun fournisseur recréé, toujours détaché, texte inchangé', async () => {
    const { tid } = await detachedPair()
    const { w, router } = await mountForm(ToolEditView, 'tool-edit', { id: String(tid) })
    await w.find('#tool-notes').setValue('une note')
    await w.find('[data-test="tool-save"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('tool'))
    expect(await db.suppliers.count()).toBe(0)
    const t = await db.tools.get(tid)
    expect(t).toMatchObject({ supplierId: null, shop: 'Wollplatz', supplierDetached: true, notes: 'une note' })
    expect(await runSuppliersReprise()).toBe(false)
    expect(await db.suppliers.count()).toBe(0)
  })

  it('choisir un fournisseur existant : relié, marqueur effacé', async () => {
    const { tid } = await detachedPair()
    const other = await db.suppliers.add({ name: 'Mercerie', address: '', phone: '', website: '', email: '', notes: '' })
    const { w, router } = await mountForm(ToolEditView, 'tool-edit', { id: String(tid) })
    await w.find('#tool-shop').setValue(String(other))
    await w.find('[data-test="tool-save"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('tool'))
    const t = await db.tools.get(tid)
    expect(t.supplierId).toBe(other)
    expect(t.shop).toBe('Mercerie')
    expect(t.supplierDetached).toBeFalsy()
  })

  it('modifier le texte « Autre » : résolution normale, fiche créée et reliée', async () => {
    const { tid } = await detachedPair()
    const { w, router } = await mountForm(ToolEditView, 'tool-edit', { id: String(tid) })
    await w.find('[data-test="supplier-custom"]').setValue('Nouvelle boutique')
    await w.find('[data-test="tool-save"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('tool'))
    const t = await db.tools.get(tid)
    expect(t.supplierId).not.toBeNull()
    expect(t.shop).toBe('Nouvelle boutique')
    expect(t.supplierDetached).toBeFalsy()
  })
})

describe('laine détachée', () => {
  it('modifier seulement la couleur : aucun fournisseur recréé, toujours détachée, texte inchangé', async () => {
    const { yid } = await detachedPair()
    const { w, router } = await mountForm(YarnEditView, 'stash-edit', { id: String(yid) })
    await w.find('#yarn-color-name').setValue('Rouge')
    await w.find('.addform__actions .btn--primary').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('stash-item'))
    expect(await db.suppliers.count()).toBe(0)
    const y = await db.yarns.get(yid)
    expect(y).toMatchObject({ supplierId: null, supplierName: 'Wollplatz', supplierDetached: true, colorName: 'Rouge' })
  })

  it('choisir un fournisseur existant : reliée, marqueur effacé', async () => {
    const { yid } = await detachedPair()
    const other = await db.suppliers.add({ name: 'Mercerie', address: '', phone: '', website: '', email: '', notes: '' })
    const { w, router } = await mountForm(YarnEditView, 'stash-edit', { id: String(yid) })
    await w.find('#yarn-supplier').setValue(String(other))
    await w.find('.addform__actions .btn--primary').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('stash-item'))
    const y = await db.yarns.get(yid)
    expect(y.supplierId).toBe(other)
    expect(y.supplierName).toBe('Mercerie')
    expect(y.supplierDetached).toBeFalsy()
  })

  it('le marqueur des laines passe la sauvegarde', () => {
    const y = { id: 1, brand: 'A', supplierId: null, supplierName: 'X', supplierDetached: true, photos: [] }
    const out = serializeYarns([y])
    const json = JSON.parse(out.files.find((f) => f.path === 'laines.json')?.data ?? out.files[0].data)
    expect(json[0].supplierDetached).toBe(true)
  })
})

describe('élément détaché : changer le texte libre', () => {
  it('outil : le texte devient le nom d\'un fournisseur existant, il est relié à celui-ci (sans doublon)', async () => {
    const { tid } = await detachedPair()
    const other = await db.suppliers.add({ name: 'Mercerie', address: '', phone: '', website: '', email: '', notes: '' })
    const { w, router } = await mountForm(ToolEditView, 'tool-edit', { id: String(tid) })
    await w.find('[data-test="supplier-custom"]').setValue('  mercerie ')
    await w.find('[data-test="tool-save"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('tool'))
    expect(await db.suppliers.count()).toBe(1)
    expect(await db.tools.get(tid)).toMatchObject({ supplierId: other, shop: 'Mercerie' })
    expect((await db.tools.get(tid)).supplierDetached).toBeFalsy()
  })

  it('outil : texte vidé, reste délié avec un texte vide et aucune fiche créée', async () => {
    const { tid } = await detachedPair()
    const { w, router } = await mountForm(ToolEditView, 'tool-edit', { id: String(tid) })
    await w.find('[data-test="supplier-custom"]').setValue('')
    await w.find('[data-test="tool-save"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('tool'))
    expect(await db.suppliers.count()).toBe(0)
    expect(await db.tools.get(tid)).toMatchObject({ supplierId: null, shop: '' })
    expect(await runSuppliersReprise()).toBe(false)
  })

  it('laine : « Autre » avec un nouveau nom crée la fiche et relie', async () => {
    const { yid } = await detachedPair()
    const { w, router } = await mountForm(YarnEditView, 'stash-edit', { id: String(yid) })
    await w.find('#yarn-supplier').setValue('__other__')
    await w.find('[data-test="supplier-custom"]').setValue('Nouvelle boutique')
    await w.find('.addform__actions .btn--primary').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('stash-item'))
    const y = await db.yarns.get(yid)
    const sup = await db.suppliers.toArray()
    expect(sup.map((x) => x.name)).toEqual(['Nouvelle boutique'])
    expect(y).toMatchObject({ supplierId: sup[0].id, supplierName: 'Nouvelle boutique' })
    expect(y.supplierDetached).toBeFalsy()
  })

  it('laine : texte libre changé pour un fournisseur existant, relie à celui-ci', async () => {
    const { yid } = await detachedPair()
    const other = await db.suppliers.add({ name: 'Mercerie', address: '', phone: '', website: '', email: '', notes: '' })
    const { w, router } = await mountForm(YarnEditView, 'stash-edit', { id: String(yid) })
    await w.find('[data-test="supplier-custom"]').setValue('MERCERIE')
    await w.find('.addform__actions .btn--primary').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('stash-item'))
    expect(await db.suppliers.count()).toBe(1)
    expect(await db.yarns.get(yid)).toMatchObject({ supplierId: other, supplierName: 'Mercerie' })
  })
})

