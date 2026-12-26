// @vitest-environment jsdom
// Formulaire de laine : le fournisseur passe par le VRAI chemin d'enregistrement (stores réels).
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createTestingPinia } from '@pinia/testing'
import { db } from '@/db/db'
import YarnEditView from '@/views/YarnEditView.vue'
import { createTestI18n, createTestRouter } from './helpers/i18n-router'

const i18n = createTestI18n()
const stubs = { YarnWeightHelp: true, ColorPickerDialog: true, YarnPurchases: true, AppIcon: true }

async function mountNew() {
  const router = createTestRouter([
    { path: '/stash/new', name: 'stash-new', component: YarnEditView },
    { path: '/stash/:id', name: 'stash-item', component: { template: '<div />' } },
  ])
  await router.push({ name: 'stash-new' })
  await router.isReady()
  const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false })
  const w = mount(YarnEditView, { global: { plugins: [pinia, i18n, router], stubs } })
  await flushPromises()
  return { w, router }
}

async function createYarn(supplierText, colorName) {
  const { w, router } = await mountNew()
  await w.find('#yarn-color-name').setValue(colorName)
  await w.find('#yarn-supplier').setValue('__other__')
  await w.find('[data-test="supplier-custom"]').setValue(supplierText)
  await w.find('.addform__actions .btn--primary').trigger('click')
  await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('stash-item'))
  return w
}

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('YarnEditView : fournisseur', () => {
  it('le champ s\'intitule « Fournisseur » à l\'écran', async () => {
    const { w } = await mountNew()
    expect(w.find('label[for="yarn-supplier"]').text()).toBe('Fournisseur')
  })

  it('« Wollplatz » puis « wollplatz  » dans deux laines donnent UN seul fournisseur', async () => {
    await createYarn('Wollplatz', 'Bleu')
    await createYarn('wollplatz  ', 'Rouge')
    const suppliers = await db.suppliers.toArray()
    expect(suppliers).toHaveLength(1)
    expect(suppliers[0].name).toBe('Wollplatz')
    const yarns = await db.yarns.toArray()
    expect(yarns).toHaveLength(2)
    for (const y of yarns) {
      expect(y.supplierId).toBe(suppliers[0].id)
      expect(y.supplierName).toBe('Wollplatz')
    }
  })

  it('sans fournisseur choisi : aucun fournisseur créé, id nul et nom vide', async () => {
    const { w, router } = await mountNew()
    await w.find('#yarn-color-name').setValue('Vert')
    await w.find('.addform__actions .btn--primary').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('stash-item'))
    expect(await db.suppliers.count()).toBe(0)
    const [y] = await db.yarns.toArray()
    expect(y.supplierId).toBeNull()
    expect(y.supplierName).toBe('')
  })
})
