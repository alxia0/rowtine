// @vitest-environment jsdom
// Import multiple (lot 1.5.2) : la porte PDF de la feuille d'ajout accepte plusieurs fichiers.
// Un seul fichier suit EXACTEMENT le parcours d'avant (relais à un fichier, écran d'import
// unique) ; deux ou plus partent vers l'écran du lot. La porte Rowtine reste à un fichier.
import { beforeEach, describe, it, expect } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { db } from '@/db/db'
import LibraryView from '@/views/LibraryView.vue'
import { useImportHandoff } from '@/stores/import-handoff'
import { createTestI18n, createTestRouter, makeTk } from './helpers/i18n-router'

const i18n = createTestI18n()
const tk = makeTk(i18n)

let router
let pinia

async function mountLib() {
  await db.patterns.clear()
  router = createTestRouter([
    { path: '/', name: 'library', component: LibraryView },
    { path: '/pattern/:id', name: 'pattern', component: { template: '<div/>' } },
    { path: '/project/new', name: 'project-new', component: { template: '<div/>' } },
    { path: '/import-local', name: 'import-local', component: { template: '<div/>' } },
    { path: '/import-batch', name: 'import-batch', component: { template: '<div/>' } },
  ])
  router.push('/')
  await router.isReady()
  pinia = createPinia()
  setActivePinia(pinia)
  const w = mount(LibraryView, { global: { plugins: [router, i18n, pinia] } })
  await flushPromises()
  await new Promise((r) => setTimeout(r, 50))
  await flushPromises()
  const trigger = w.findAll('button').find((b) => b.text().includes(tk('pattern.add')))
  await trigger.trigger('click')
  await flushPromises()
  return w
}

async function pick(w, sel, files) {
  const input = w.find(sel)
  Object.defineProperty(input.element, 'files', { value: files, configurable: true })
  await input.trigger('change')
  await flushPromises()
}

describe('LibraryView : import de plusieurs PDF', () => {
  beforeEach(async () => {
    await db.open()
  })

  it('la porte PDF porte `multiple`, la porte Rowtine non', async () => {
    const w = await mountLib()
    expect(w.find('.lib-import__input--pdf').attributes('multiple')).toBeDefined()
    expect(w.find('.lib-import__input--rowtine').attributes('multiple')).toBeUndefined()
  })

  it('UN seul PDF : ancien parcours (relais à un fichier, écran d’import unique, aucun lot)', async () => {
    const w = await mountLib()
    const f = new File(['%PDF'], 'seul.pdf')
    await pick(w, '.lib-import__input--pdf', [f])
    expect(router.currentRoute.value.name).toBe('import-local')
    expect(router.currentRoute.value.query).toEqual({})
    const h = useImportHandoff(pinia)
    expect(h.takeBatch()).toBe(null)
    expect(h.take()).toBe(f)
  })

  it('deux PDF ou plus : écran du lot, fichiers relayés dans l’ordre choisi', async () => {
    const w = await mountLib()
    const a = new File(['%PDF'], 'a.pdf')
    const b = new File(['%PDF'], 'b.pdf')
    const c = new File(['%PDF'], 'c.pdf')
    await pick(w, '.lib-import__input--pdf', [a, b, c])
    expect(router.currentRoute.value.name).toBe('import-batch')
    const h = useImportHandoff(pinia)
    expect(h.take()).toBe(null)
    expect(h.takeBatch()).toEqual([a, b, c])
  })

  it('la porte Rowtine garde son parcours à un fichier, même si plusieurs arrivaient', async () => {
    const w = await mountLib()
    const a = new File(['PK'], 'a.rowtine')
    const b = new File(['PK'], 'b.rowtine')
    await pick(w, '.lib-import__input--rowtine', [a, b])
    expect(router.currentRoute.value.name).toBe('import-local')
    expect(router.currentRoute.value.query).toEqual({ format: 'rowtine' })
    const h = useImportHandoff(pinia)
    expect(h.takeBatch()).toBe(null)
    expect(h.take()).toBe(a)
  })
})
