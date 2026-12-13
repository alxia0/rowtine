// @vitest-environment jsdom
// La carte de relecture de l'écran d'import propose d'ajouter un diagramme depuis le PDF du
// patron, quand ce PDF a été gardé. VRAI routeur (comme local-pdf-import-preview-nav.spec.js) :
// avec le routeur mocké des autres specs, un `await` manquant devant `router.replace` serait
// invisible.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { zipSync, strToU8 } from 'fflate'
import fr from '@/i18n/fr.json'
import { createTestI18n, createTestRouter } from './helpers/i18n-router'

vi.mock('@/utils/pdf-import', () => ({ parsePdfLocally: vi.fn() }))

import { parsePdfLocally } from '@/utils/pdf-import'
import LocalPdfImportView from '@/views/LocalPdfImportView.vue'
import { usePatternsStore } from '@/stores/patterns'

const i18n = createTestI18n()
const stubs = { AppHeader: true, AppIcon: true }

const resultat = (pdf) => ({
  scanned: false,
  pattern: { name: 'Pull torsadé', photos: [], pdf },
  reader: {
    sizeLabels: [],
    sections: [{ id: 'corps', kind: 'body', title: 'Corps', steps: [{ text: 'Monter 80 mailles.' }] }],
    reference: {},
  },
  warnings: [],
  confidence: { global: 90, level: 'high', bySection: {} },
  stats: {},
})

const App = { template: '<RouterView />' }

function creerRouteur() {
  return createTestRouter([
    { path: '/', name: 'library', component: { template: '<div />' } },
    { path: '/import', name: 'import-local', component: LocalPdfImportView },
    { path: '/guide', name: 'guide', component: { template: '<div />' } },
    { path: '/p/:id', name: 'pattern', component: { template: '<div />' } },
    { path: '/p/:id/correct', name: 'pattern-correct', component: { template: '<div />' } },
  ])
}

async function settle() {
  await flushPromises()
  await new Promise((r) => setTimeout(r))
  await flushPromises()
}

const bouton = (w, texte) => w.findAll('button').find((b) => b.text().includes(texte))

async function importer(file) {
  vi.spyOn(usePatternsStore(), 'add').mockResolvedValue(9)
  const router = creerRouteur()
  router.push('/')
  await router.isReady()
  router.push('/import')
  await settle()
  const w = mount(App, { global: { plugins: [i18n, router], stubs } })
  await settle()
  const input = w.find('input[type=file]')
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await input.trigger('change')
  await settle()
  return { w, router }
}

const pdfFile = () => new File(['x'], 'pull.pdf')

beforeEach(() => {
  setActivePinia(createPinia())
  parsePdfLocally.mockReset()
})

describe('écran d’import : ajouter un diagramme depuis le PDF', () => {
  it('PDF gardé : la ligne et le bouton s’affichent, le bouton ouvre l’éditeur sur le raccourci', async () => {
    parsePdfLocally.mockResolvedValue(resultat('data:application/pdf;base64,AA=='))
    const { w, router } = await importer(pdfFile())

    expect(w.text()).toContain(fr.importLocal.pdfDiagramLead)
    const btn = bouton(w, fr.correction.pdfDiagramAdd)
    expect(btn).toBeTruthy()
    await btn.trigger('click')
    await settle()

    const r = router.currentRoute.value
    expect(r.name).toBe('pattern-correct')
    expect(r.params.id).toBe('9')
    expect(r.query.pdfImage).toBe('1')

    router.back()
    await settle()
    expect(router.currentRoute.value.name).toBe('pattern')
    expect(router.currentRoute.value.params.id).toBe('9')
  })

  it('PDF absent : ni ligne ni bouton', async () => {
    parsePdfLocally.mockResolvedValue(resultat(''))
    const { w } = await importer(pdfFile())
    expect(w.find('.done').exists()).toBe(true) // précondition : la carte est bien là
    expect(w.text()).not.toContain(fr.importLocal.pdfDiagramLead)
    expect(bouton(w, fr.correction.pdfDiagramAdd)).toBeUndefined()
  })

  it('retour du guide : la ligne est encore là', async () => {
    parsePdfLocally.mockResolvedValue(resultat('data:application/pdf;base64,AA=='))
    const { w, router } = await importer(pdfFile())
    expect(w.text()).toContain(fr.importLocal.pdfDiagramLead)

    await bouton(w, fr.importLocal.doneHowToFix).trigger('click')
    await settle()
    expect(router.currentRoute.value.name).toBe('guide')

    router.back()
    await settle()
    expect(router.currentRoute.value.name).toBe('import-local')
    expect(w.text()).toContain(fr.importLocal.pdfDiagramLead)
    expect(bouton(w, fr.correction.pdfDiagramAdd)).toBeTruthy()
  })

  it('voie zip sans PDF : pas de ligne', async () => {
    const md = '---\nrowtine: 1\ntitle: Mini Patron\nsizes: Taille unique\n---\n\n## Corps {body}\n\n- Monter 20 mailles.\n'
    const zip = new File([zipSync({ 'patron.md': strToU8(md) })], 'mini.zip', { type: 'application/zip' })
    const { w } = await importer(zip)
    expect(parsePdfLocally).not.toHaveBeenCalled()
    expect(w.text()).toContain('Mini Patron') // précondition : le zip a bien été importé
    expect(w.text()).not.toContain(fr.importLocal.pdfDiagramLead)
    expect(bouton(w, fr.correction.pdfDiagramAdd)).toBeUndefined()
  })
})
