// @vitest-environment jsdom
// Sélecteur de fournisseur partagé : options, « Autre… », fiche dont le fournisseur a disparu.
// Les libellés sont lus à l'écran (rendus), pas seulement par leur clé.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createTestingPinia } from '@pinia/testing'
import { db } from '@/db/db'
import SupplierSelect from '@/components/SupplierSelect.vue'
import { useSuppliersStore } from '@/stores/suppliers'
import { createTestI18n } from './helpers/i18n-router'

const i18n = createTestI18n()

async function mountSelect(props = {}) {
  const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false })
  const store = useSuppliersStore(pinia)
  const w = mount(SupplierSelect, { props: { id: 'sel', ...props }, global: { plugins: [pinia, i18n] } })
  await flushPromises()
  return { w, store }
}

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('SupplierSelect', () => {
  it('propose « Aucun fournisseur », les fournisseurs par nom et « Autre… » (texte rendu en français)', async () => {
    await db.suppliers.bulkAdd([{ name: 'Wollplatz' }, { name: 'Alpaga' }])
    const { w } = await mountSelect()
    const labels = w.findAll('option').map((o) => o.text())
    expect(labels).toEqual(['Aucun fournisseur', 'Alpaga', 'Wollplatz', 'Autre…'])
  })

  it('choisir un fournisseur émet son id et son nom', async () => {
    await db.suppliers.bulkAdd([{ name: 'Wollplatz' }])
    const { w, store } = await mountSelect()
    const id = store.suppliers[0].id
    await w.find('select').setValue(String(id))
    expect(w.emitted('update:supplierId').at(-1)).toEqual([id])
    expect(w.emitted('update:supplierName').at(-1)).toEqual(['Wollplatz'])
  })

  it('« Autre… » ouvre le champ libre et la saisie émet le nom, sans id', async () => {
    const { w } = await mountSelect()
    expect(w.find('[data-test="supplier-custom"]').exists()).toBe(false)
    await w.find('select').setValue('__other__')
    const input = w.find('[data-test="supplier-custom"]')
    expect(input.exists()).toBe(true)
    expect(input.attributes('placeholder')).toBe('Saisis le nom du fournisseur')
    expect(w.emitted('update:supplierId').at(-1)).toEqual([null])
    await input.setValue('Kinki')
    expect(w.emitted('update:supplierName').at(-1)).toEqual(['Kinki'])
  })

  it('une fiche sans id mais avec un nom affiche ce nom dans le champ libre', async () => {
    const { w } = await mountSelect({ supplierId: null, supplierName: 'Kinki' })
    expect(w.find('select').element.value).toBe('__other__')
    expect(w.find('[data-test="supplier-custom"]').element.value).toBe('Kinki')
  })

  it('un fournisseur supprimé : le nom mémorisé s\'affiche en texte, sans erreur', async () => {
    const { w } = await mountSelect({ supplierId: 999, supplierName: 'Ancienne boutique' })
    expect(w.find('[data-test="supplier-orphan"]').text()).toBe('Ancienne boutique')
    expect(w.find('select').element.value).toBe('')
  })
})
