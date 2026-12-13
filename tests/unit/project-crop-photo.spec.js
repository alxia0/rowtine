// @vitest-environment jsdom
// Composant : la visionneuse plein écran recadre une photo du projet après coup (lot « ajout de
// plusieurs photos », tâche 4). `cropper.crop` est mocké : le recadreur lui-même est couvert ailleurs.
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
vi.mock('@/backup/saf-folder', () => ({ folderName: async () => 'Rowtine', hasFolder: async () => true }))

import ProjectDetailView from '@/views/ProjectDetailView.vue'
import { useSnackbarStore } from '@/stores/snackbar'
import { useProjectsStore } from '@/stores/projects'
import { useCropperStore } from '@/stores/cropper'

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

async function openViewerOn(w, i) {
  await w.findAll('.pthumb__open')[i].trigger('click')
  await flushPromises()
}
const cropBtn = () => document.body.querySelector('[data-test="viewer-crop"]')

let crop
beforeEach(async () => {
  setActivePinia(createPinia())
  crop = vi.spyOn(useCropperStore(), 'crop')
  i18n.global.locale.value = 'fr'
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('visionneuse : recadrer une photo après coup', () => {
  it('recadreur validé : la photo est remplacée au même rang, couverture et nombre inchangés, message avec « Annuler »', async () => {
    const pid = await seed(3, 2)
    crop.mockResolvedValue(jpg(50))
    const w = mountDetail()
    await flushPromises()
    await openViewerOn(w, 1)
    cropBtn().click()
    await vi.waitFor(async () => expect((await db.projects.get(pid)).photos[1]).toBe(jpg(50)))
    await flushPromises()
    expect(crop).toHaveBeenCalledWith(jpg(2))
    const p = await db.projects.get(pid)
    expect(p.photos).toEqual([jpg(1), jpg(50), jpg(3)])
    expect(p.coverIndex).toBe(2)
    const snack = useSnackbarStore()
    expect(snack.message).toBe('Photo recadrée.')
    expect(snack.actionLabel).toBe('Annuler')
    w.unmount()
  })

  it('recadreur annulé (null) : aucune écriture, aucun message', async () => {
    const pid = await seed(2)
    crop.mockResolvedValue(null)
    const w = mountDetail()
    await flushPromises()
    const update = vi.spyOn(useProjectsStore(), 'update')
    const show = vi.spyOn(useSnackbarStore(), 'show')
    await openViewerOn(w, 0)
    cropBtn().click()
    await vi.waitFor(() => expect(crop).toHaveBeenCalledTimes(1))
    // Laisse le temps à une écriture fautive (relecture IndexedDB puis update) de se produire.
    await new Promise((r) => setTimeout(r, 100))
    await flushPromises()
    expect(update).not.toHaveBeenCalled()
    expect(show).not.toHaveBeenCalled()
    expect((await db.projects.get(pid)).photos).toEqual([jpg(1), jpg(2)])
    w.unmount()
  })

  it('« Annuler » remet l’image d’origine au même rang, couverture inchangée', async () => {
    const pid = await seed(3, 1)
    crop.mockResolvedValue(jpg(50))
    const w = mountDetail()
    await flushPromises()
    await openViewerOn(w, 2)
    cropBtn().click()
    await vi.waitFor(async () => expect((await db.projects.get(pid)).photos[2]).toBe(jpg(50)))
    await flushPromises()
    useSnackbarStore().runAction()
    await flushPromises()
    const p = await db.projects.get(pid)
    expect(p.photos).toEqual([jpg(1), jpg(2), jpg(3)])
    expect(p.coverIndex).toBe(1)
    w.unmount()
  })

  it('« Annuler » après la suppression d’une photo AVANT : l’original revient à la place de la recadrée, rien d’autre ne bouge', async () => {
    const pid = await seed(4)
    crop.mockResolvedValue(jpg(50))
    const w = mountDetail()
    await flushPromises()
    await openViewerOn(w, 2)
    cropBtn().click()
    await vi.waitFor(async () => expect((await db.projects.get(pid)).photos[2]).toBe(jpg(50)))
    await flushPromises()
    // Pendant que le message est visible, la photo d'index 0 disparaît : la recadrée passe au rang 1.
    await db.projects.update(pid, { photos: [jpg(2), jpg(50), jpg(4)] })
    useSnackbarStore().runAction()
    await vi.waitFor(async () => expect((await db.projects.get(pid)).photos).toEqual([jpg(2), jpg(3), jpg(4)]))
    w.unmount()
  })

  it('« Annuler » alors que la photo recadrée a été supprimée entre-temps : aucune écriture', async () => {
    const pid = await seed(3)
    crop.mockResolvedValue(jpg(50))
    const w = mountDetail()
    await flushPromises()
    await openViewerOn(w, 1)
    cropBtn().click()
    await vi.waitFor(async () => expect((await db.projects.get(pid)).photos[1]).toBe(jpg(50)))
    await flushPromises()
    await db.projects.update(pid, { photos: [jpg(1), jpg(3)] })
    const update = vi.spyOn(useProjectsStore(), 'update')
    useSnackbarStore().runAction()
    await new Promise((r) => setTimeout(r, 100))
    await flushPromises()
    expect(update).not.toHaveBeenCalled()
    expect((await db.projects.get(pid)).photos).toEqual([jpg(1), jpg(3)])
    w.unmount()
  })

  it('le bouton Recadrer est dans la visionneuse, quelle que soit la photo ouverte', async () => {
    await seed(3)
    const w = mountDetail()
    await flushPromises()
    for (const i of [0, 1, 2]) {
      await openViewerOn(w, i)
      expect(cropBtn()).not.toBeNull()
      expect(cropBtn().getAttribute('aria-label')).toBe('Recadrer la photo')
      document.body.querySelector('.viewer__close').click()
      await flushPromises()
    }
    w.unmount()
  })

  it('recadreur ouvert par-dessus : Échap et flèches ne ferment ni ne font défiler la visionneuse', async () => {
    await seed(3)
    crop.mockImplementation(() => new Promise(() => {}))
    const w = mountDetail()
    await flushPromises()
    await openViewerOn(w, 1)
    cropBtn().click()
    await flushPromises()
    useCropperStore().open = true
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(document.body.querySelector('.viewer')).not.toBeNull()
    expect(document.body.querySelector('.viewer__count').textContent).toContain('2 / 3')
    w.unmount()
  })

  // B8 : pendant le recadrage (qui dure), la liste a pu changer. La recadrée remplace l'ORIGINAL,
  // retrouvé par sa valeur : jamais un trou, jamais une autre photo écrasée.
  it('la photo est supprimée avant la fin du recadrage : aucune écriture, aucun trou', async () => {
    const pid = await seed(3)
    let finishCrop
    crop.mockImplementation(() => new Promise((r) => (finishCrop = r)))
    const w = mountDetail()
    await flushPromises()
    await openViewerOn(w, 2)
    cropBtn().click()
    await vi.waitFor(() => expect(finishCrop).toBeDefined())
    await db.projects.update(pid, { photos: [jpg(1), jpg(2)] })
    const update = vi.spyOn(useProjectsStore(), 'update')
    finishCrop(jpg(50))
    await new Promise((r) => setTimeout(r, 100))
    await flushPromises()
    expect(update).not.toHaveBeenCalled()
    expect((await db.projects.get(pid)).photos).toEqual([jpg(1), jpg(2)])
    w.unmount()
  })

  it('une photo AVANT est supprimée pendant le recadrage : la recadrée remplace l’original, pas sa voisine', async () => {
    const pid = await seed(3)
    let finishCrop
    crop.mockImplementation(() => new Promise((r) => (finishCrop = r)))
    const w = mountDetail()
    await flushPromises()
    await openViewerOn(w, 1)
    cropBtn().click()
    await vi.waitFor(() => expect(finishCrop).toBeDefined())
    await db.projects.update(pid, { photos: [jpg(2), jpg(3)] })
    finishCrop(jpg(50))
    await vi.waitFor(async () => expect((await db.projects.get(pid)).photos).toEqual([jpg(50), jpg(3)]))
    w.unmount()
  })

  // B7 : la vue est réutilisée d'un projet à l'autre ; la recadrée va au projet de départ.
  it('changement de projet pendant le recadrage : la recadrée va au projet de départ', async () => {
    const pidB = await db.projects.add({ name: 'Bonnet', technique: 'knitting', status: 'wip', photos: [jpg(2), jpg(8)] })
    const pidA = await seed(2)
    let finishCrop
    crop.mockImplementation(() => new Promise((r) => (finishCrop = r)))
    const w = mountDetail()
    await flushPromises()
    await openViewerOn(w, 1)
    cropBtn().click()
    await vi.waitFor(() => expect(finishCrop).toBeDefined())
    w.vm.project = await db.projects.get(pidB)
    await flushPromises()
    finishCrop(jpg(50))
    await vi.waitFor(async () => expect((await db.projects.get(pidA)).photos).toEqual([jpg(1), jpg(50)]))
    expect((await db.projects.get(pidB)).photos).toEqual([jpg(2), jpg(8)])
    expect(w.vm.project.id).toBe(pidB)
    // « Annuler » remet l'original dans le projet de départ, sans toucher à l'autre.
    useSnackbarStore().runAction()
    await vi.waitFor(async () => expect((await db.projects.get(pidA)).photos).toEqual([jpg(1), jpg(2)]))
    expect((await db.projects.get(pidB)).photos).toEqual([jpg(2), jpg(8)])
    w.unmount()
  })
})

