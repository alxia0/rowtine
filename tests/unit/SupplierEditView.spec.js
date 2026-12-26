// @vitest-environment jsdom
// Fiche fournisseur : créer, modifier, supprimer (dialogue de confirmation), liens externes, retour.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createTestingPinia } from '@pinia/testing'
import { db } from '@/db/db'
import SupplierEditView from '@/views/SupplierEditView.vue'
import { createTestI18n, createTestRouter } from './helpers/i18n-router'

const i18n = createTestI18n()
const stubs = { AppIcon: true }

async function mountAt(location) {
  const router = createTestRouter([
    { path: '/expenses', name: 'expenses', component: { template: '<div />' } },
    { path: '/suppliers/new', name: 'supplier-new', component: SupplierEditView },
    { path: '/suppliers/:id/edit', name: 'supplier-edit', component: SupplierEditView },
  ])
  await router.push(location)
  await router.isReady()
  const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false })
  const w = mount(SupplierEditView, { attachTo: document.body, global: { plugins: [pinia, i18n, router], stubs } })
  await flushPromises()
  await flushPromises()
  return { w, router }
}

async function seed(extra = {}) {
  const id = await db.suppliers.add({ name: 'Wollplatz', address: '1 rue du Fil, Lille', phone: '01 23 45 67 89', website: 'wollplatz.de', email: 'a@b.fr', notes: 'bien', ...extra })
  return id
}

beforeEach(async () => {
  document.body.innerHTML = ''
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('fiche fournisseur', () => {
  it('créer : enregistre la fiche et ramène à l\'onglet Fournisseurs', async () => {
    const { w, router } = await mountAt('/suppliers/new')
    await w.find('#supplier-name').setValue('  Laines du Nord ')
    await w.find('#supplier-phone').setValue('0102')
    await w.find('[data-test="supplier-save"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('expenses'))
    expect(router.currentRoute.value.query.onglet).toBe('fournisseurs')
    const rows = await db.suppliers.toArray()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ name: 'Laines du Nord', phone: '0102' })
  })

  it('créer sans nom : message d\'erreur, rien d\'écrit', async () => {
    const { w } = await mountAt('/suppliers/new')
    await w.find('[data-test="supplier-save"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-test="supplier-error"]').text()).toBe('Le nom est obligatoire.')
    expect(await db.suppliers.count()).toBe(0)
  })

  it('créer avec un nom déjà pris (casse et espaces ignorés) est refusé', async () => {
    await seed()
    const { w } = await mountAt('/suppliers/new')
    await w.find('#supplier-name').setValue(' WOLLPLATZ ')
    await w.find('[data-test="supplier-save"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-test="supplier-error"]').text()).toBe('Un fournisseur porte déjà ce nom.')
    expect(await db.suppliers.count()).toBe(1)
  })

  it('modifier : charge la fiche, enregistre, et le renommage atteint les laines et outils liés', async () => {
    const id = await seed()
    const yid = await db.yarns.add({ brand: 'A', supplierId: id, supplierName: 'Wollplatz' })
    const tid = await db.tools.add({ type: 'circular', category: 'needle', shop: 'Wollplatz', supplierId: id })
    const { w, router } = await mountAt(`/suppliers/${id}/edit`)
    expect(w.find('#supplier-name').element.value).toBe('Wollplatz')
    await w.find('#supplier-name').setValue('Wollplatz NL')
    await w.find('#supplier-notes').setValue('nouvelle note')
    await w.find('[data-test="supplier-save"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('expenses'))
    expect(await db.suppliers.get(id)).toMatchObject({ name: 'Wollplatz NL', notes: 'nouvelle note' })
    expect((await db.yarns.get(yid)).supplierName).toBe('Wollplatz NL')
    expect((await db.tools.get(tid)).shop).toBe('Wollplatz NL')
  })

  it('modifier : renommer vers le nom d\'un autre fournisseur est refusé', async () => {
    const id = await seed()
    await seed({ name: 'Mercerie' })
    const { w, router } = await mountAt(`/suppliers/${id}/edit`)
    await w.find('#supplier-name').setValue('mercerie')
    await w.find('[data-test="supplier-save"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-test="supplier-error"]').text()).toBe('Un fournisseur porte déjà ce nom.')
    expect((await db.suppliers.get(id)).name).toBe('Wollplatz')
    expect(router.currentRoute.value.name).toBe('supplier-edit')
  })

  it('supprimer : le dialogue cite le nombre d\'éléments détachés, annuler ne supprime rien', async () => {
    const id = await seed()
    await db.yarns.add({ brand: 'A', supplierId: id, supplierName: 'Wollplatz' })
    await db.yarns.add({ brand: 'B', supplierId: id, supplierName: 'Wollplatz' })
    await db.tools.add({ type: 'circular', category: 'needle', shop: 'Wollplatz', supplierId: id })
    const { w } = await mountAt(`/suppliers/${id}/edit`)
    await w.find('[data-test="supplier-delete"]').trigger('click')
    await flushPromises()
    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog.textContent).toContain('Supprimer ce fournisseur ?')
    expect(dialog.textContent).toContain('2 laines et 1 outil')
    document.body.querySelector('[data-test="confirm-cancel"]').click()
    await flushPromises()
    expect(await db.suppliers.count()).toBe(1)
  })

  it('supprimer : confirmé, la fiche disparaît, les éléments gardent le nom, retour à l\'onglet', async () => {
    const id = await seed()
    const yid = await db.yarns.add({ brand: 'A', supplierId: id, supplierName: 'Wollplatz' })
    const { w, router } = await mountAt(`/suppliers/${id}/edit`)
    await w.find('[data-test="supplier-delete"]').trigger('click')
    await flushPromises()
    document.body.querySelector('[data-test="confirm-ok"]').click()
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('expenses'))
    expect(router.currentRoute.value.query.onglet).toBe('fournisseurs')
    expect(await db.suppliers.count()).toBe(0)
    expect(await db.yarns.get(yid)).toMatchObject({ supplierId: null, supplierName: 'Wollplatz' })
  })

  it('le site et l\'adresse sont des liens externes sûrs ; téléphone et e-mail ouvrent le système', async () => {
    const id = await seed()
    const { w } = await mountAt(`/suppliers/${id}/edit`)
    const site = w.find('[data-test="supplier-website-link"]')
    expect(site.attributes('href')).toBe('https://wollplatz.de')
    expect(site.attributes('target')).toBe('_blank')
    expect(site.attributes('rel')).toContain('noopener')
    expect(site.text()).toBe('Ouvrir le site')
    const addr = w.find('[data-test="supplier-address-link"]')
    expect(addr.attributes('href')).toContain('openstreetmap.org/search?query=1%20rue%20du%20Fil%2C%20Lille')
    expect(addr.attributes('target')).toBe('_blank')
    expect(w.find('[data-test="supplier-phone-link"]').attributes('href')).toBe('tel:0123456789')
    expect(w.find('[data-test="supplier-email-link"]').attributes('href')).toBe('mailto:a@b.fr')
  })

  it('un site en javascript: ne donne aucun lien ; champs vides, aucun lien', async () => {
    const id = await seed({ website: 'javascript:alert(1)', address: '', phone: '', email: '' })
    const { w } = await mountAt(`/suppliers/${id}/edit`)
    expect(w.find('[data-test="supplier-website-link"]').exists()).toBe(false)
    expect(w.find('[data-test="supplier-address-link"]').exists()).toBe(false)
    expect(w.find('[data-test="supplier-phone-link"]').exists()).toBe(false)
  })

  describe('aucune requête réseau', () => {
    let spies
    let realXhr
    let hadBeacon
    beforeEach(() => {
      realXhr = globalThis.XMLHttpRequest
      hadBeacon = 'sendBeacon' in navigator
      const open = vi.fn()
      const send = vi.fn()
      function FakeXhr() { this.open = open; this.send = send }
      globalThis.XMLHttpRequest = FakeXhr
      navigator.sendBeacon = vi.fn()
      spies = { fetch: vi.fn(), open, send, beacon: navigator.sendBeacon }
      vi.stubGlobal('fetch', spies.fetch)
    })
    afterEach(() => {
      vi.unstubAllGlobals()
      globalThis.XMLHttpRequest = realXhr
      if (!hadBeacon) delete navigator.sendBeacon
    })
    const none = () => {
      expect(spies.fetch).not.toHaveBeenCalled()
      expect(spies.open).not.toHaveBeenCalled()
      expect(spies.send).not.toHaveBeenCalled()
      expect(spies.beacon).not.toHaveBeenCalled()
    }

    it('l\'ouverture, la saisie, les liens et l\'enregistrement ne déclenchent aucun appel', async () => {
      const id = await seed()
      const { w, router } = await mountAt(`/suppliers/${id}/edit`)
      none()
      // Un clic sur un lien ne fait que laisser le système ouvrir l'adresse : aucun appel de notre part.
      const stop = (e) => e.preventDefault()
      document.addEventListener('click', stop)
      for (const k of ['website', 'address', 'phone', 'email']) await w.find(`[data-test="supplier-${k}-link"]`).trigger('click')
      document.removeEventListener('click', stop)
      await w.find('#supplier-notes').setValue('x')
      await w.find('[data-test="supplier-save"]').trigger('click')
      await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('expenses'))
      none()
    })

    it('le garde-fou voit un appel s\'il y en a (le test peut échouer)', () => {
      globalThis.fetch('https://exemple.test')
      expect(spies.fetch).toHaveBeenCalledTimes(1)
    })
  })

  it('Annuler ramène à l\'onglet Fournisseurs sans rien écrire', async () => {
    const { w, router } = await mountAt('/suppliers/new')
    await w.find('#supplier-name').setValue('Brouillon')
    await w.find('[data-test="supplier-cancel"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('expenses'))
    expect(router.currentRoute.value.query.onglet).toBe('fournisseurs')
    expect(await db.suppliers.count()).toBe(0)
  })

  it('le dialogue accorde au singulier (une seule laine) et compte la corbeille', async () => {
    const id = await seed()
    await db.yarns.add({ brand: 'A', supplierId: id, supplierName: 'Wollplatz' })
    await db.trash.add({ type: 'yarn', name: 'B', deletedAt: 1, payload: { id: 99, brand: 'B', supplierId: id, supplierName: 'Wollplatz' } })
    const { w } = await mountAt(`/suppliers/${id}/edit`)
    await w.find('[data-test="supplier-delete"]').trigger('click')
    await flushPromises()
    const text = document.body.querySelector('[role="dialog"]').textContent
    expect(text).toContain('1 laine et 1 élément de la corbeille')
    expect(text).toContain('sans lien avec une fiche')
    document.body.querySelector('[data-test="confirm-cancel"]').click()
    await flushPromises()
    await db.trash.clear()
    const { w: w2 } = await mountAt(`/suppliers/${id}/edit`)
    await w2.find('[data-test="supplier-delete"]').trigger('click')
    await flushPromises()
    const t2 = [...document.body.querySelectorAll('[role="dialog"]')].pop().textContent
    expect(t2).toContain('sur 1 laine, sans lien avec une fiche')
  })
})
