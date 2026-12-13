// @vitest-environment jsdom
// Composant : l'onglet Photos ajoute plusieurs photos d'un coup (lot « ajout de plusieurs photos »).
// `pickPhotosForGallery` est mocké : la sélection et le décodage sont couverts par photo.spec.js.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import { db } from '@/db/db'
import i18n from '@/i18n'

const nav = vi.hoisted(() => ({
  route: { params: {}, query: {} },
  router: { push: vi.fn(), replace: vi.fn(), back: vi.fn() },
}))
vi.mock('vue-router', () => ({ useRoute: () => nav.route, useRouter: () => nav.router }))

const pick = vi.hoisted(() => vi.fn())
vi.mock('@/utils/photo', async (importOriginal) => ({
  ...(await importOriginal()),
  pickPhotosForGallery: (...a) => pick(...a),
}))
vi.mock('@/backup/saf-folder', () => ({ folderName: async () => 'Rowtine', hasFolder: async () => true }))

import ProjectDetailView from '@/views/ProjectDetailView.vue'
import { useSnackbarStore } from '@/stores/snackbar'
import { useProjectsStore } from '@/stores/projects'

const jpg = (n) => `data:image/jpeg;base64,/9j/${'A'.repeat(4 * n)}`

async function seed(photoCount, coverIndex = 0) {
  const pid = await db.projects.add({
    name: 'Pull Torsadé',
    technique: 'knitting',
    status: 'wip',
    coverIndex,
    photos: Array.from({ length: photoCount }, (_, i) => jpg(i + 1)),
  })
  nav.route.params = { id: String(pid) }
  nav.route.query = { tab: 'photos' }
  return pid
}

function mountDetail() {
  return mount(ProjectDetailView, {
    attachTo: document.body,
    global: { plugins: [i18n], stubs: { StatusBadge: true, CounterCard: true, CounterForm: true } },
  })
}

beforeEach(async () => {
  setActivePinia(createPinia())
  pick.mockReset()
  i18n.global.locale.value = 'fr'
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

// L'écriture IndexedDB (fake) dépasse flushPromises : on attend la fin de l'ajout (bouton réactivé).
const settled = (w) => vi.waitFor(() => expect(addBtn(w).attributes('disabled')).toBeUndefined())
const addBtn = (w) => w.find('[data-test="photos-add"]')

describe('onglet Photos : ajout de plusieurs photos', () => {
  it('3 photos rendues : ajoutées à la suite, couverture inchangée, une seule mise à jour, bilan', async () => {
    const pid = await seed(2, 1)
    pick.mockResolvedValue({ photos: [jpg(11), jpg(12), jpg(13)], failed: 0, truncated: 0 })
    const w = mountDetail()
    await flushPromises()
    const update = vi.spyOn(useProjectsStore(), 'update')
    await addBtn(w).trigger('click')
    await settled(w)
    await flushPromises()
    const p = await db.projects.get(pid)
    expect(p.photos).toEqual([jpg(1), jpg(2), jpg(11), jpg(12), jpg(13)])
    expect(p.coverIndex).toBe(1)
    expect(update).toHaveBeenCalledTimes(1)
    expect(w.findAll('.pthumb')).toHaveLength(5)
    expect(useSnackbarStore().message).toBe('3 photos ajoutées.')
  })

  it('aucune photo (null) : rien n’est écrit, aucun message', async () => {
    const pid = await seed(2)
    pick.mockResolvedValue(null)
    const w = mountDetail()
    await flushPromises()
    const update = vi.spyOn(useProjectsStore(), 'update')
    const show = vi.spyOn(useSnackbarStore(), 'show')
    await addBtn(w).trigger('click')
    await settled(w)
    expect(update).not.toHaveBeenCalled()
    expect(show).not.toHaveBeenCalled()
    expect((await db.projects.get(pid)).photos).toHaveLength(2)
  })

  it('une photo en échec : les autres sont ajoutées et le bilan le dit', async () => {
    const pid = await seed(0)
    pick.mockResolvedValue({ photos: [jpg(11), jpg(12)], failed: 1, truncated: 0 })
    const w = mountDetail()
    await flushPromises()
    const show = vi.spyOn(useSnackbarStore(), 'show')
    await addBtn(w).trigger('click')
    await settled(w)
    expect((await db.projects.get(pid)).photos).toHaveLength(2)
    const msgs = show.mock.calls.map((c) => c[0]).join(' | ')
    expect(msgs).toContain('2 photos ajoutées.')
    expect(msgs).toContain("1 photo n'a pas pu être ajoutée.")
  })

  it('sélection tronquée : le message donne le nombre choisi et le plafond de 20', async () => {
    await seed(0)
    pick.mockResolvedValue({ photos: [jpg(11)], failed: 0, truncated: 5 })
    const w = mountDetail()
    await flushPromises()
    const show = vi.spyOn(useSnackbarStore(), 'show')
    await addBtn(w).trigger('click')
    await settled(w)
    const msgs = show.mock.calls.map((c) => c[0]).join(' | ')
    expect(msgs).toContain('Tu as choisi 25 photos : les 20 premières sont ajoutées, choisis les autres ensuite.')
  })

  it('pendant l’ajout : bouton désactivé, pas de second appel, bandeau de progression', async () => {
    await seed(0)
    let resolve
    let progress
    pick.mockImplementation((_crop, opts) => {
      progress = opts.onProgress
      return new Promise((r) => (resolve = r))
    })
    const w = mountDetail()
    await flushPromises()
    await addBtn(w).trigger('click')
    await flushPromises()
    expect(addBtn(w).attributes('disabled')).toBeDefined()
    await addBtn(w).trigger('click')
    expect(pick).toHaveBeenCalledTimes(1)
    progress({ done: 1, total: 3 })
    await flushPromises()
    const bar = w.find('[data-test="photos-add-progress"]')
    expect(bar.attributes('role')).toBe('status')
    expect(bar.text()).toBe('Ajout : 1 sur 3')
    resolve(null)
    await settled(w)
    expect(addBtn(w).attributes('disabled')).toBeUndefined()
    // La région reste montée (région vivante), seul son texte s'efface.
    expect(w.find('[data-test="photos-add-progress"]').text()).toBe('')
  })

  // B12 : une région vivante insérée EN MÊME TEMPS que son texte n'est pas annoncée par certains
  // lecteurs d'écran. Elle est donc montée d'avance, vide, et seul son texte change.
  it('la région de progression est montée avant l’ajout, vide, puis reçoit le texte', async () => {
    await seed(0)
    let progress
    let resolve
    pick.mockImplementation((_crop, opts) => {
      progress = opts.onProgress
      return new Promise((r) => (resolve = r))
    })
    const w = mountDetail()
    await flushPromises()
    const before = w.find('[data-test="photos-add-progress"]')
    expect(before.exists()).toBe(true)
    expect(before.attributes('role')).toBe('status')
    expect(before.text()).toBe('')
    await addBtn(w).trigger('click')
    progress({ done: 0, total: 3 })
    await flushPromises()
    const during = w.find('[data-test="photos-add-progress"]')
    expect(during.element).toBe(before.element)
    expect(during.text()).toBe('Ajout : 0 sur 3')
    resolve(null)
    await settled(w)
  })

  // B13 : base pleine (20 photos dans un seul enregistrement) : l'écriture lève. Un message, et le
  // bouton se réactive.
  it('l’écriture du projet échoue : message d’échec, bouton réactivé', async () => {
    const pid = await seed(1)
    pick.mockResolvedValue({ photos: [jpg(11), jpg(12)], failed: 0, truncated: 0 })
    const w = mountDetail()
    await flushPromises()
    vi.spyOn(useProjectsStore(), 'update').mockRejectedValue(new Error('QuotaExceededError'))
    const show = vi.spyOn(useSnackbarStore(), 'show')
    await addBtn(w).trigger('click')
    await settled(w)
    await vi.waitFor(() => expect(show).toHaveBeenCalledWith("Cette photo n'a pas pu être importée : essaies-en une autre."))
    expect((await db.projects.get(pid)).photos).toEqual([jpg(1)])
  })

  // B7 : la vue est réutilisée d'un projet à l'autre (même composant, `loadAll` au changement de
  // route). Les photos choisies vont au projet sur lequel on a appuyé, pas à celui affiché ensuite.
  it('changement de projet pendant le décodage : les photos vont au projet de départ', async () => {
    const pidB = await db.projects.add({ name: 'Bonnet', technique: 'knitting', status: 'wip', photos: [jpg(7)] })
    const pidA = await seed(1)
    let resolve
    pick.mockImplementation(() => new Promise((r) => (resolve = r)))
    const w = mountDetail()
    await flushPromises()
    await addBtn(w).trigger('click')
    w.vm.project = await db.projects.get(pidB)
    await flushPromises()
    resolve({ photos: [jpg(11)], failed: 0, truncated: 0 })
    await settled(w)
    await flushPromises()
    expect((await db.projects.get(pidA)).photos).toEqual([jpg(1), jpg(11)])
    expect((await db.projects.get(pidB)).photos).toEqual([jpg(7)])
    // L'écran, lui, reste sur le projet affiché.
    expect(w.vm.project.id).toBe(pidB)
  })

  it('relit le projet frais : une modification faite pendant le décodage n’est pas écrasée', async () => {
    const pid = await seed(1)
    let resolve
    pick.mockImplementation(() => new Promise((r) => (resolve = r)))
    const w = mountDetail()
    await flushPromises()
    await addBtn(w).trigger('click')
    await db.projects.update(pid, { photos: [jpg(1), jpg(99)] })
    resolve({ photos: [jpg(11)], failed: 0, truncated: 0 })
    await settled(w)
    expect((await db.projects.get(pid)).photos).toEqual([jpg(1), jpg(99), jpg(11)])
  })
})
