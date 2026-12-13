// @vitest-environment jsdom
// Composant — « Enregistrer sur le téléphone » (lot 1.5.2, intent du 29/11) : mode « Sélectionner »
// de l'onglet Photos (ProjectDetailView), retour qui en sort, progression au-delà de cinq images,
// messages de confirmation et d'accès perdu (usePartageSave). `saveToPartage` est mocké : le
// stockage lui-même est couvert par partage.spec.js et partage-service.spec.js.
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

const saveToPartage = vi.hoisted(() => vi.fn())
vi.mock('@/backup/backup-service', async (importOriginal) => ({
  ...(await importOriginal()),
  saveToPartage: (...a) => saveToPartage(...a),
}))
vi.mock('@/backup/saf-folder', () => ({ folderName: async () => 'Rowtine', hasFolder: async () => true }))

import ProjectDetailView from '@/views/ProjectDetailView.vue'
import { useSnackbarStore } from '@/stores/snackbar'
import { useFolderChangeStore } from '@/stores/folder-change'
import { partagePhotoName } from '@/backup/partage'

const jpg = (n) => `data:image/jpeg;base64,/9j/${'A'.repeat(4 * n)}`

async function seed(photoCount) {
  const pid = await db.projects.add({
    name: 'Pull Torsadé',
    technique: 'knitting',
    status: 'wip',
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
  saveToPartage.mockReset()
  saveToPartage.mockImplementation(async (items) => ({ ok: true, written: items.length }))
  i18n.global.locale.value = 'fr'
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

async function enterSelection(w) {
  await w.find('[data-test="photos-select"]').trigger('click')
  await flushPromises()
}

describe('onglet Photos : mode « Sélectionner »', () => {
  it('la vignette coche au lieu d’ouvrir, plus de suppression ni de couverture, compteur dans le bouton', async () => {
    await seed(3)
    const w = mountDetail()
    await flushPromises()
    expect(w.findAll('.pthumb__del')).toHaveLength(3)
    await enterSelection(w)
    expect(w.findAll('.pthumb__del')).toHaveLength(0)
    expect(w.findAll('.pthumb__cover')).toHaveLength(0)
    const boxes = w.findAll('[data-test="photo-select"]')
    expect(boxes).toHaveLength(3)
    const save = w.find('[data-test="photos-save-to-phone"]')
    expect(save.attributes('disabled')).toBeDefined()
    await boxes[2].trigger('click')
    expect(boxes[2].attributes('aria-checked')).toBe('true')
    expect(save.text()).toContain('Enregistrer sur le téléphone (1)')
    expect(save.attributes('disabled')).toBeUndefined()
    await w.find('[data-test="photos-select-all"]').trigger('click')
    expect(save.text()).toContain('(3)')
    w.unmount()
  })

  it('enregistre les photos choisies sous leur nom de rang, dans l’ordre, puis referme la sélection', async () => {
    await seed(3)
    const w = mountDetail()
    await flushPromises()
    await enterSelection(w)
    const boxes = w.findAll('[data-test="photo-select"]')
    await boxes[2].trigger('click')
    await boxes[0].trigger('click')
    await w.find('[data-test="photos-save-to-phone"]').trigger('click')
    await flushPromises()
    const items = saveToPartage.mock.calls[0][0]
    expect(items.map((i) => i.name)).toEqual([partagePhotoName('Pull Torsadé', jpg(1)), partagePhotoName('Pull Torsadé', jpg(3))])
    expect(items[0].name).toMatch(/^pull-torsade-photo-[0-9a-f]{8}\.jpg$/)
    expect(items[1].dataUrl).toBe(jpg(3))
    expect(useSnackbarStore().message).toBe('2 photos enregistrées dans Rowtine/Partage')
    expect(w.find('[data-test="photos-save-bar"]').exists()).toBe(false)
    w.unmount()
  })

  it('une seule photo : message au singulier', async () => {
    await seed(2)
    const w = mountDetail()
    await flushPromises()
    await enterSelection(w)
    await w.findAll('[data-test="photo-select"]')[1].trigger('click')
    await w.find('[data-test="photos-save-to-phone"]').trigger('click')
    await flushPromises()
    expect(useSnackbarStore().message).toBe('1 photo enregistrée dans Rowtine/Partage')
    w.unmount()
  })

  it('handleBackPressed() sort de la sélection sans changer d’onglet', async () => {
    await seed(2)
    const w = mountDetail()
    await flushPromises()
    await enterSelection(w)
    expect(w.vm.handleBackPressed()).toBe(true)
    await flushPromises()
    expect(w.find('[data-test="photos-save-bar"]').exists()).toBe(false)
    expect(w.vm.tab).toBe('photos')
    w.unmount()
  })

  it('changer d’onglet quitte la sélection', async () => {
    await seed(2)
    const w = mountDetail()
    await flushPromises()
    await enterSelection(w)
    await w.vm.changeTab('infos')
    await w.vm.changeTab('photos')
    await flushPromises()
    expect(w.find('[data-test="photos-save-bar"]').exists()).toBe(false)
    expect(w.find('[data-test="photos-select"]').exists()).toBe(true)
    w.unmount()
  })

  // Depuis le 02/12 : dès la première image, pas seulement au-delà de 5 (4 s pour 2 photos
  // sur le Huawei, et un bouton grisé comme seul signe de vie).
  for (const [count, shown] of [
    [1, true],
    [2, true],
    [6, true],
  ]) {
    it(`progression ${shown ? 'affichée' : 'absente'} pour ${count} images`, async () => {
      let release
      saveToPartage.mockImplementation(async (items, { onProgress }) => {
        onProgress({ done: 1, total: items.length })
        await new Promise((r) => (release = r))
        return { ok: true, written: items.length }
      })
      await seed(count)
      const w = mountDetail()
      await flushPromises()
      await enterSelection(w)
      await w.find('[data-test="photos-select-all"]').trigger('click')
      w.find('[data-test="photos-save-to-phone"]').trigger('click')
      await flushPromises()
      const progress = w.find('[data-test="photos-save-progress"]')
      expect(progress.exists()).toBe(shown)
      if (shown) expect(progress.text()).toBe(`Enregistrement : 1 sur ${count}`)
      release()
      await flushPromises()
      w.unmount()
    })
  }

  it('accès au dossier perdu : message, « Choisir le dossier » ouvre la porte du dossier, sélection gardée', async () => {
    saveToPartage.mockResolvedValue({ ok: false, skipped: 'permission' })
    await seed(1)
    const w = mountDetail()
    await flushPromises()
    await enterSelection(w)
    await w.find('[data-test="photo-select"]').trigger('click')
    await w.find('[data-test="photos-save-to-phone"]').trigger('click')
    await flushPromises()
    const snack = useSnackbarStore()
    expect(snack.message).toContain("n'est plus accessible")
    expect(snack.actionLabel).toBe('Choisir le dossier')
    snack.runAction()
    expect(useFolderChangeStore().requested).toBe(true)
    expect(w.find('[data-test="photos-save-bar"]').exists()).toBe(true)
    w.unmount()
  })

  it('échec d’écriture : message court et action « Copier l’erreur »', async () => {
    saveToPartage.mockResolvedValue({ ok: false, error: 'écriture impossible : Partage/x.jpg' })
    await seed(1)
    const w = mountDetail()
    await flushPromises()
    await enterSelection(w)
    await w.find('[data-test="photo-select"]').trigger('click')
    await w.find('[data-test="photos-save-to-phone"]').trigger('click')
    await flushPromises()
    const snack = useSnackbarStore()
    expect(snack.message).toBe("L'enregistrement sur le téléphone a échoué : écriture impossible : Partage/x.jpg")
    expect(snack.actionLabel).toBe("Copier l'erreur")
    w.unmount()
  })

  it('visionneuse : une photo seule s’enregistre', async () => {
    await seed(2)
    const w = mountDetail()
    await flushPromises()
    await w.findAll('.pthumb__open')[1].trigger('click')
    await flushPromises()
    const btn = document.body.querySelector('[data-test="viewer-save-to-phone"]')
    expect(btn.getAttribute('aria-label')).toBe('Enregistrer la photo sur le téléphone')
    btn.click()
    await flushPromises()
    expect(saveToPartage.mock.calls[0][0].map((i) => i.name)).toEqual([partagePhotoName('Pull Torsadé', jpg(2))])
    w.unmount()
  })

  // B12 : région vivante montée d'avance dans la visionneuse, seul son texte change.
  it('visionneuse : la région de progression est montée vide, puis reçoit le texte', async () => {
    let release
    saveToPartage.mockImplementation(async (items, { onProgress }) => {
      onProgress({ done: 0, total: items.length })
      await new Promise((r) => (release = r))
      return { ok: true, written: items.length }
    })
    await seed(2)
    const w = mountDetail()
    await flushPromises()
    await w.findAll('.pthumb__open')[1].trigger('click')
    await flushPromises()
    const region = document.body.querySelector('[data-test="viewer-save-progress"]')
    expect(region).not.toBeNull()
    expect(region.getAttribute('role')).toBe('status')
    expect(region.textContent.trim()).toBe('')
    document.body.querySelector('[data-test="viewer-save-to-phone"]').click()
    await flushPromises()
    expect(document.body.querySelector('[data-test="viewer-save-progress"]')).toBe(region)
    expect(region.textContent.trim()).toBe('Enregistrement : 0 sur 1')
    release()
    await flushPromises()
    expect(region.textContent.trim()).toBe('')
    w.unmount()
  })
})

