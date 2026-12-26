// @vitest-environment jsdom
// Écran Dépenses : sous-onglets « Dépenses » et « Fournisseurs » (routeur réel, stores réels).
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createTestingPinia } from '@pinia/testing'
import { db } from '@/db/db'
import ExpensesView from '@/views/ExpensesView.vue'
import { createTestI18n, createTestRouter } from './helpers/i18n-router'

const i18n = createTestI18n()
const stubs = { BackToTop: true }

async function mountAt(location) {
  const router = createTestRouter([
    { path: '/expenses', name: 'expenses', component: ExpensesView },
    { path: '/suppliers/new', name: 'supplier-new', component: { template: '<div />' } },
    { path: '/suppliers/:id/edit', name: 'supplier-edit', component: { template: '<div />' } },
  ])
  await router.push(location)
  await router.isReady()
  const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false })
  const w = mount(ExpensesView, { global: { plugins: [pinia, i18n, router], stubs } })
  await flushPromises()
  await flushPromises()
  return { w, router }
}

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

const tabs = (w) => w.findAll('[role="tab"]')

describe('Dépenses : sous-onglets', () => {
  it('deux onglets visibles même sans aucune dépense, Dépenses actif par défaut', async () => {
    const { w } = await mountAt('/expenses')
    expect(tabs(w).map((x) => x.text())).toEqual(['Dépenses', 'Fournisseurs'])
    expect(tabs(w)[0].attributes('aria-selected')).toBe('true')
    expect(w.text()).toContain('Aucun achat enregistré pour l\'instant.')
  })

  it('?onglet=fournisseurs ouvre le bon onglet ; toucher l\'autre onglet change la route', async () => {
    const { w, router } = await mountAt('/expenses?onglet=fournisseurs')
    expect(tabs(w)[1].attributes('aria-selected')).toBe('true')
    expect(w.find('[data-test="supplier-list"]').exists()).toBe(true)
    await tabs(w)[0].trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.onglet).toBeUndefined()
  })

  it('toucher « Fournisseurs » écrit ?onglet=fournisseurs', async () => {
    const { w, router } = await mountAt('/expenses')
    await tabs(w)[1].trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.onglet).toBe('fournisseurs')
  })

  it('onglet Fournisseurs vide : texte d\'aide et bouton d\'ajout qui ouvre la création', async () => {
    const { w, router } = await mountAt('/expenses?onglet=fournisseurs')
    expect(w.text()).toContain('Aucun fournisseur pour l\'instant.')
    const add = w.find('[data-test="supplier-add"]')
    expect(add.text()).toContain('Ajouter un fournisseur')
    await add.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('supplier-new')
  })

  it('la liste montre le nom et le nombre d\'éléments liés, et un appui ouvre la fiche', async () => {
    const wid = await db.suppliers.add({ name: 'Wollplatz', address: '', phone: '', website: '', email: '', notes: '' })
    await db.suppliers.add({ name: 'Mercerie', address: '', phone: '', website: '', email: '', notes: '' })
    await db.yarns.add({ brand: 'A', supplierId: wid, supplierName: 'Wollplatz' })
    await db.yarns.add({ brand: 'B', supplierId: wid, supplierName: 'Wollplatz' })
    await db.tools.add({ type: 'circular', category: 'needle', shop: 'Wollplatz', supplierId: wid })
    const { w, router } = await mountAt('/expenses?onglet=fournisseurs')
    const row = w.find(`[data-test="supplier-row-${wid}"]`)
    expect(row.text()).toContain('Wollplatz')
    expect(row.text()).toContain('2 laines')
    expect(row.text()).toContain('1 outil')
    expect(w.text()).toContain('Aucun élément lié') // Mercerie
    expect(w.text()).not.toContain('Aucun fournisseur pour l\'instant.')
    await row.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('supplier-edit')
    expect(router.currentRoute.value.params.id).toBe(String(wid))
  })
})
