// @vitest-environment jsdom
// Raccourci « Ajouter un diagramme du PDF » de l'écran de correction : page du PDF,
// recadrage, puis insertion sous l'étape du curseur, ou repli dans les photos du patron.
// ReaderTextEditor et PdfPagePickerDialog sont mockés ; l'éditeur mocké applique pourtant
// l'insertion au texte (comme le vrai) pour que le test d'enregistrement soit réel.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import { db } from '@/db/db'
import i18n from '@/i18n'

const nav = vi.hoisted(() => ({
  route: { name: 'pattern-correct', params: {}, query: {} },
  router: { push: vi.fn(), replace: vi.fn(), back: vi.fn() },
}))
vi.mock('vue-router', () => ({
  useRoute: () => nav.route,
  useRouter: () => nav.router,
  onBeforeRouteLeave: vi.fn(),
}))

const editor = vi.hoisted(() => ({ insert: null }))
vi.mock('@/components/ReaderTextEditor.vue', () => ({
  default: {
    name: 'ReaderTextEditor',
    props: ['md', 'images', 'sizeLabels', 'imageActions'],
    emits: ['update:md', 'cursor-line', 'cursor-moved'],
    setup(props, { expose, emit }) {
      expose({
        revealLine: () => true,
        insertImageLine: (line, mdPath, src) => {
          const ok = editor.insert(line, mdPath, src)
          if (ok) {
            const lines = props.md.split('\n')
            lines.splice(line, 0, `  ![](${mdPath})`)
            emit('update:md', lines.join('\n'))
          }
          return ok
        },
      })
      return () => null
    },
  },
}))

vi.mock('@/components/PdfPagePickerDialog.vue', async () => {
  const { h } = await import('vue')
  return {
  __esModule: true,
  default: {
    name: 'PdfPagePickerDialog',
    props: ['open', 'pdf'],
    emits: ['update:open', 'pick'],
    setup(props) {
      return () => h('div', { 'data-open': String(props.open) })
    },
  },
  }
})

import CorrectionView from '@/views/CorrectionView.vue'
import { useCropperStore } from '@/stores/cropper'
import { useSnackbarStore } from '@/stores/snackbar'
import { readerToEditable } from '@/utils/pattern-md/reader-editable'
import { imageAnchorLine, truncateStepText } from '@/utils/pattern-md/step-line'
import { assetImagePath } from '@/utils/pattern-md/resolve-images'
import { makeTk } from './helpers/i18n-router'

const tk = makeTk(i18n)

const CROP = 'data:image/png;base64,CROP'
const READER = {
  sizeLabels: ['S', 'M', 'L'],
  sections: [
    {
      id: 'corps',
      title: 'Corps',
      steps: [{ t: 'Rang 1 : monter.' }, { t: 'Rang 2 : tricoter.' }],
    },
  ],
}
const MD = readerToEditable(READER).md
const lineOf = (needle) => MD.split('\n').findIndex((l) => l.includes(needle)) + 1

const wrappers = []
let snackbar
let cropSpy
async function mountCorrection({ pdf = 'data:application/pdf;base64,AA==', query = {}, reader = READER } = {}) {
  const patternId = await db.patterns.add({ name: 'P', type: 'knitting', reader, pdf, gallery: [] })
  nav.route = { name: 'pattern-correct', params: { id: String(patternId) }, query }
  const pinia = createPinia()
  setActivePinia(pinia)
  cropSpy = vi.spyOn(useCropperStore(), 'crop')
  snackbar = useSnackbarStore()
  vi.spyOn(snackbar, 'show')
  const w = mount(CorrectionView, { global: { plugins: [pinia, i18n] } })
  wrappers.push(w)
  for (let i = 0; i < 4; i++) {
    await flushPromises()
    await new Promise((r) => setTimeout(r))
  }
  return { w, patternId }
}

// Le raccourci porte data-test="pdf-diagram-picker" (attribut hérité par le stub) : on le
// distingue ainsi de l'instance de la bande galerie.
function pickerOfShortcut(w) {
  return w.findAllComponents({ name: 'PdfPagePickerDialog' }).find((c) => c.attributes('data-test') === 'pdf-diagram-picker')
}
const galleryToggle = (w) => w.find('.gallery-strip__toggle')
const galleryCountText = (n) => tk('correction.galleryToggle', { count: n })
const setCursor = async (w, n) => {
  w.findComponent({ name: 'ReaderTextEditor' }).vm.$emit('cursor-moved', n)
  await flushPromises()
}
async function pick(w) {
  pickerOfShortcut(w).vm.$emit('pick', 'data:image/png;base64,PAGE')
  await flushPromises()
}

beforeEach(async () => {
  editor.insert = vi.fn(() => true)
  nav.router.back.mockClear()
  await db.patterns.clear()
})
afterEach(() => {
  while (wrappers.length) wrappers.pop().unmount()
  vi.restoreAllMocks()
})

describe('CorrectionView : ajouter un diagramme du PDF', () => {
  it('sans PDF, pas de bouton', async () => {
    const { w } = await mountCorrection({ pdf: '' })
    expect(w.find('[data-test="pdf-diagram-add"]').exists()).toBe(false)
  })

  it('avec PDF, le bouton ouvre le choix de la page', async () => {
    const { w } = await mountCorrection()
    expect(pickerOfShortcut(w).props('open')).toBe(false)
    await w.find('[data-test="pdf-diagram-add"]').trigger('click')
    expect(pickerOfShortcut(w).props('open')).toBe(true)
    expect(w.find('[data-test="pdf-diagram-add"]').text()).toContain(tk('correction.pdfDiagramAdd'))
  })

  it('la phrase d\'aide décrit le bouton (aria-describedby pointe sur elle)', async () => {
    const { w } = await mountCorrection()
    const id = w.find('[data-test="pdf-diagram-add"]').attributes('aria-describedby')
    expect(id).toBeTruthy()
    const hint = w.element.querySelector(`#${id}`)
    expect(hint).not.toBeNull()
    expect(hint.textContent).toContain(tk('correction.pdfDiagramHint'))
  })

  it('page recadrée et curseur sur un rang : insertion sous l\'étape', async () => {
    const { w } = await mountCorrection()
    cropSpy.mockResolvedValue(CROP)
    const line = lineOf('Rang 1')
    await setCursor(w, line)
    await pick(w)
    expect(editor.insert).toHaveBeenCalledTimes(1)
    expect(editor.insert).toHaveBeenCalledWith(imageAnchorLine(MD, line), assetImagePath(CROP), CROP)
    expect(galleryToggle(w).text()).toContain(galleryCountText(0))
    expect(snackbar.show).toHaveBeenCalledTimes(1)
    expect(snackbar.show).toHaveBeenCalledWith(tk('correction.pdfDiagramInserted', { step: 'Rang 1 : monter.' }))
  })

  it('étape de plus de 60 caractères : le message porte la version tronquée', async () => {
    const long = `Rang 1 : ${'tricoter en côtes '.repeat(5)}fin.`
    const reader = { sizeLabels: ['S'], sections: [{ id: 'corps', title: 'Corps', steps: [{ t: long }] }] }
    const md = readerToEditable(reader).md
    const { w } = await mountCorrection({ reader })
    cropSpy.mockResolvedValue(CROP)
    await setCursor(w, md.split('\n').findIndex((l) => l.includes('Rang 1')) + 1)
    await pick(w)
    expect(long.length).toBeGreaterThan(60)
    expect(snackbar.show).toHaveBeenCalledWith(tk('correction.pdfDiagramInserted', { step: truncateStepText(long) }))
    expect(snackbar.show.mock.calls[0][0]).toContain('…')
    expect(snackbar.show.mock.calls[0][0]).not.toContain('fin.')
  })

  it('étape au texte vide : message sans guillemets vides', async () => {
    const reader = { sizeLabels: ['S'], sections: [{ id: 'corps', title: 'Corps', steps: [{ t: '****' }] }] }
    const md = readerToEditable(reader).md
    const { w } = await mountCorrection({ reader })
    cropSpy.mockResolvedValue(CROP)
    const line = md.split('\n').findIndex((l) => l.startsWith('-')) + 1
    await setCursor(w, line)
    expect(imageAnchorLine(md, line)).not.toBeNull()
    await pick(w)
    expect(editor.insert).toHaveBeenCalledTimes(1)
    expect(snackbar.show).toHaveBeenCalledTimes(1)
    expect(snackbar.show).toHaveBeenCalledWith(tk('correction.pdfDiagramInsertedNoStep'))
  })

  it('recadrage annulé : rien ne change', async () => {
    const { w } = await mountCorrection()
    cropSpy.mockResolvedValue(null)
    await setCursor(w, lineOf('Rang 1'))
    await pick(w)
    expect(cropSpy).toHaveBeenCalledTimes(1)
    expect(editor.insert).not.toHaveBeenCalled()
    expect(galleryToggle(w).text()).toContain(galleryCountText(0))
    expect(snackbar.show).not.toHaveBeenCalled()
  })

  it('curseur hors étape : l\'image va dans les photos du patron', async () => {
    const { w } = await mountCorrection()
    cropSpy.mockResolvedValue(CROP)
    await setCursor(w, lineOf('## Corps'))
    expect(imageAnchorLine(MD, lineOf('## Corps'))).toBeNull()
    await pick(w)
    expect(editor.insert).not.toHaveBeenCalled()
    expect(galleryToggle(w).text()).toContain(galleryCountText(1))
    expect(galleryToggle(w).attributes('aria-expanded')).toBe('true')
    expect(snackbar.show).toHaveBeenCalledWith(tk('correction.pdfDiagramToGallery'))
  })

  it('insertion refusée par l\'éditeur : repli sur les photos', async () => {
    const { w } = await mountCorrection()
    cropSpy.mockResolvedValue(CROP)
    editor.insert = vi.fn(() => false)
    await setCursor(w, lineOf('Rang 1'))
    await pick(w)
    expect(editor.insert).toHaveBeenCalledTimes(1)
    expect(galleryToggle(w).text()).toContain(galleryCountText(1))
    expect(snackbar.show).toHaveBeenCalledWith(tk('correction.pdfDiagramToGallery'))
  })

  it('erreur de recadrage : message d\'erreur, rien ne change', async () => {
    const { w } = await mountCorrection()
    cropSpy.mockRejectedValue(new Error('boom'))
    await setCursor(w, lineOf('Rang 1'))
    await pick(w)
    expect(editor.insert).not.toHaveBeenCalled()
    expect(galleryToggle(w).text()).toContain(galleryCountText(0))
    expect(snackbar.show).toHaveBeenCalledWith(tk('patternExtras.pickError'))
  })

  it('paramètre pdfImage=1 : défile jusqu\'au bouton', async () => {
    const spy = vi.fn()
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = spy
    try {
      const { w } = await mountCorrection({ query: { pdfImage: '1' } })
      expect(spy).toHaveBeenCalled()
      expect(spy.mock.contexts.every((el) => el === w.find('[data-test="pdf-diagram-add"]').element)).toBe(true)
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })

  it('sans le paramètre pdfImage, aucun défilement', async () => {
    const spy = vi.fn()
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = spy
    try {
      await mountCorrection({ query: {} })
      expect(spy).not.toHaveBeenCalled()
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })

  it('enregistrer après le raccourci garde l\'image', async () => {
    const { w, patternId } = await mountCorrection()
    cropSpy.mockResolvedValue(CROP)
    await setCursor(w, lineOf('Rang 1'))
    await pick(w)
    const save = w.findAll('button').find((b) => b.text().includes(tk('correction.save')))
    await save.trigger('click')
    await vi.waitFor(() => expect(nav.router.back).toHaveBeenCalled(), { timeout: 10000 })
    const persisted = await db.patterns.get(patternId)
    const corps = persisted.reader.sections.find((s) => s.id === 'corps')
    expect(corps.steps.some((s) => Array.isArray(s.imgs) && s.imgs.includes(CROP))).toBe(true)
  })
})
