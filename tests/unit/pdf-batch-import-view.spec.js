// @vitest-environment jsdom
// Écran de l'import multiple de PDF (lot 1.5.2, PdfBatchImportView.vue) : indicateur
// « Patron n sur N », bilan par fichier avec accès à chaque fiche, arrêt, plafond, garde.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createTestingPinia } from '@pinia/testing'
import fr from '@/i18n/fr.json'
import { createTestI18n, makeTk } from './helpers/i18n-router'

vi.mock('@/utils/pdf-import', () => ({ parsePdfLocally: vi.fn() }))
vi.mock('@/utils/import-kind', async (orig) => ({ ...(await orig()), sniffFile: vi.fn(async () => 'pdf') }))
const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() } }))
vi.mock('vue-router', () => ({ useRouter: () => router }))

import { parsePdfLocally } from '@/utils/pdf-import'
import PdfBatchImportView from '@/views/PdfBatchImportView.vue'
import { usePatternsStore } from '@/stores/patterns'
import { useImportHandoff } from '@/stores/import-handoff'
import { useImportReportStore } from '@/stores/import-report'
import { useImportBatchStore } from '@/stores/import-batch'
import { isImportRunning, endImport } from '@/backup/import-guard'
import { BATCH_STATUS, MAX_BATCH_FILES } from '@/utils/import-queue'
import { detectRejection } from '@/utils/pdf-import/reject'

const i18n = createTestI18n()
const tk = makeTk(i18n)
const stubs = { AppHeader: true, AppIcon: true, ImportProgress: true }

const ok = (name, warnings = []) => ({
  pattern: { name, photos: [] },
  reader: { sizeLabels: [], sections: [{ id: 's' }], reference: {} },
  warnings,
  confidence: { global: 90 },
  blocking: { blocked: false, reasons: [] },
  rejected: null,
})
const scanned = () => ({ pattern: null, reader: null, warnings: [], rejected: detectRejection([]) })

function deferred() {
  let resolve
  const promise = new Promise((r) => (resolve = r))
  return { promise, resolve }
}

function setup(files, { keepStores } = {}) {
  const pinia = keepStores || createTestingPinia({ createSpy: vi.fn, stubActions: false })
  let nextId = 50
  usePatternsStore(pinia).add.mockImplementation(async () => nextId++)
  if (files) useImportHandoff(pinia).setBatch(files)
  const w = mount(PdfBatchImportView, { global: { plugins: [pinia, i18n], stubs } })
  return { w, pinia }
}

const pdf = (name) => new File(['%PDF'], name)

beforeEach(() => {
  parsePdfLocally.mockReset()
  router.push.mockClear()
  router.replace.mockClear()
})
afterEach(() => {
  while (isImportRunning()) endImport()
})

describe('PdfBatchImportView', () => {
  it('affiche « Patron n sur N » et le nom du fichier en cours, un fichier à la fois', async () => {
    const pending = []
    parsePdfLocally.mockImplementation(() => {
      const d = deferred()
      pending.push(d)
      return d.promise
    })
    const { w } = setup([pdf('un.pdf'), pdf('deux.pdf'), pdf('trois.pdf')])
    await flushPromises()
    expect(w.find('[data-test="batch-now"]').text()).toContain(tk('importBatch.progress', { n: 1, total: 3 }))
    expect(w.find('[data-test="batch-now"]').text()).toContain('un.pdf')
    expect(isImportRunning()).toBe(true)
    pending[0].resolve(ok('Un'))
    await flushPromises()
    expect(pending).toHaveLength(2)
    expect(w.find('[data-test="batch-now"]').text()).toContain(tk('importBatch.progress', { n: 2, total: 3 }))
    expect(w.find('[data-test="batch-now"]').text()).toContain('deux.pdf')
    // Le fichier déjà traité apparaît déjà dans la liste.
    expect(w.findAll('[data-test="batch-files"] li')).toHaveLength(1)
    pending[1].resolve(scanned())
    await flushPromises()
    pending[2].resolve(ok('Trois', ['w1', 'w2']))
    await flushPromises()
    expect(w.find('[data-test="batch-now"]').exists()).toBe(false)
    expect(isImportRunning()).toBe(false)
  })

  it('bilan : un fichier refusé au milieu n’arrête pas la suite ; chaque patron importé a son accès à la fiche et ses avertissements', async () => {
    parsePdfLocally
      .mockResolvedValueOnce(ok('Un'))
      .mockResolvedValueOnce(scanned())
      .mockResolvedValueOnce(ok('Trois', ['w1', 'w2']))
    const { w, pinia } = setup([pdf('un.pdf'), pdf('scan.pdf'), pdf('trois.pdf')])
    await flushPromises()
    const summary = w.find('[data-test="batch-summary"]')
    expect(summary.text()).toContain(fr.importBatch.doneTitle)
    expect(summary.text()).toContain(tk('importBatch.doneCount', { n: 2, total: 3 }, 2))
    expect(summary.text()).toContain(fr.importLocal.caveatTitle)
    const rows = w.findAll('[data-test="batch-files"] li')
    expect(rows.map((r) => r.attributes('data-status'))).toEqual([BATCH_STATUS.IMPORTED, BATCH_STATUS.REJECTED, BATCH_STATUS.IMPORTED])
    expect(rows[1].text()).toContain(fr.importBatch.line.scanned)
    expect(rows[2].text()).toContain('Trois')
    expect(rows[2].text()).toContain(tk('importLocal.warnings', { n: 2 }))
    const open = w.findAll('[data-test="batch-open"]')
    expect(open).toHaveLength(2)
    await open[1].trigger('click')
    expect(router.push).toHaveBeenCalledWith({ name: 'pattern', params: { id: 51 } })
    // Chaque patron retrouve SES avertissements à l'ouverture de sa fiche.
    const report = useImportReportStore(pinia)
    expect(report.consume(51)).toEqual({ warnings: ['w1', 'w2'], lowConfidence: false })
    expect(report.consume(50)).toEqual({ warnings: [], lowConfidence: false })
    // Pas de relecture forcée : aucune navigation automatique.
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('arrêt pendant le 2e fichier : bilan tout de suite, son résultat tardif n’est pas enregistré, le 3e n’est pas analysé', async () => {
    const pending = []
    parsePdfLocally.mockImplementation(() => {
      const d = deferred()
      pending.push(d)
      return d.promise
    })
    const { w, pinia } = setup([pdf('un.pdf'), pdf('deux.pdf'), pdf('trois.pdf')])
    await flushPromises()
    pending[0].resolve(ok('Un'))
    await flushPromises()
    await w.find('[data-test="batch-stop"]').trigger('click')
    await flushPromises()
    const rows = w.findAll('[data-test="batch-files"] li')
    expect(rows.map((r) => r.attributes('data-status'))).toEqual([BATCH_STATUS.IMPORTED, BATCH_STATUS.NOT_PROCESSED, BATCH_STATUS.NOT_PROCESSED])
    expect(rows[2].text()).toContain(fr.importBatch.line.cancelled)
    // L'analyse en cours finit en arrière-plan : son résultat est ignoré, la garde se lève alors.
    pending[1].resolve(ok('Deux'))
    await flushPromises()
    expect(pending).toHaveLength(2)
    expect(usePatternsStore(pinia).add).toHaveBeenCalledTimes(1)
    expect(isImportRunning()).toBe(false)
  })

  it(`plafond : au-delà de ${MAX_BATCH_FILES} fichiers, message clair et fichiers en trop notés`, async () => {
    parsePdfLocally.mockImplementation(async () => ok('P'))
    const files = Array.from({ length: MAX_BATCH_FILES + 2 }, (_, i) => pdf(`p${i + 1}.pdf`))
    const { w } = setup(files)
    await w.vm.$nextTick()
    expect(w.find('[data-test="batch-over-limit"]').text()).toContain(tk('importBatch.overLimit', { chosen: MAX_BATCH_FILES + 2, max: MAX_BATCH_FILES }))
    await flushPromises()
    expect(parsePdfLocally).toHaveBeenCalledTimes(MAX_BATCH_FILES)
    const rows = w.findAll('[data-test="batch-files"] li')
    expect(rows).toHaveLength(MAX_BATCH_FILES + 2)
    expect(rows[MAX_BATCH_FILES + 1].text()).toContain(tk('importBatch.line.overLimit', { max: MAX_BATCH_FILES }))
    expect(w.find('[data-test="batch-over-limit"]').exists()).toBe(true)
  })

  it('retour depuis une fiche : le bilan est restitué ; sans bilan ni lot, retour à la bibliothèque', async () => {
    parsePdfLocally.mockResolvedValueOnce(ok('Un')).mockResolvedValueOnce(ok('Deux'))
    const { w, pinia } = setup([pdf('un.pdf'), pdf('deux.pdf')])
    await flushPromises()
    w.unmount()
    const again = mount(PdfBatchImportView, { global: { plugins: [pinia, i18n], stubs } })
    await flushPromises()
    expect(again.findAll('[data-test="batch-open"]')).toHaveLength(2)
    expect(router.replace).not.toHaveBeenCalled()

    useImportBatchStore(pinia).clear()
    mount(PdfBatchImportView, { global: { plugins: [pinia, i18n], stubs } })
    expect(router.replace).toHaveBeenCalledWith({ name: 'library' })
  })

  it('un lot quitté en cours, dont l’analyse finit tard, n’écrase pas le bilan d’un lot suivant', async () => {
    const pending = []
    parsePdfLocally.mockImplementation((f) => {
      if (f.name.startsWith('vieux')) {
        const d = deferred()
        pending.push(d)
        return d.promise
      }
      return Promise.resolve(ok(f.name))
    })
    const { w, pinia } = setup([pdf('vieux1.pdf'), pdf('vieux2.pdf')])
    await flushPromises()
    w.unmount() // quitter l'écran arrête le lot ; l'analyse de vieux1 continue
    useImportHandoff(pinia).setBatch([pdf('neuf1.pdf'), pdf('neuf2.pdf')])
    const b = mount(PdfBatchImportView, { global: { plugins: [pinia, i18n], stubs } })
    await flushPromises()
    pending[0].resolve(ok('Vieux'))
    await flushPromises()
    const names = useImportBatchStore(pinia).items.map((it) => it.fileName)
    expect(names).toEqual(['neuf1.pdf', 'neuf2.pdf'])
    expect(b.findAll('[data-test="batch-open"]')).toHaveLength(2)
  })
})
