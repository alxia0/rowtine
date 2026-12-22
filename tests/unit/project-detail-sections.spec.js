// @vitest-environment jsdom
// Fiche projet — onglet Sections unifié : aperçu « reader » dérivé, cochage sans navigation,
// guard v-if sur les cases. Les attentes sont des FAITS OBSERVABLES (`vi.waitFor` relit le
// DOM jusqu'à ce que l'attente soit vraie), pas des délais : les tuiles n'existent qu'après
// la cascade Dexie lancée au montage (~92 ms mesurées sous charge), et les six
// `setTimeout(40)` d'origine perdaient cette course une fois sur deux (05/09). Même philosophie que le `expect.poll` de
// tests/e2e/stats-journal-jours-actifs.spec.js, transposée à l'idiome des tests unitaires
// (cf. vitest.config.js : timeout explicite, plafonné sous le testTimeout de 20000 ms).
import { describe, it, expect, vi } from 'vitest'
import { useSettingsStore } from '@/stores/settings'
import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import fr from '@/i18n/fr.json'
import { db } from '@/db/db'
import ProjectDetailView from '@/views/ProjectDetailView.vue'
import { createTestI18n, createTestRouter } from './helpers/i18n-router'

const i18n = createTestI18n()

// Le pont keep-awake n'existe qu'en natif : la rangée « écran allumé » ne se rend que s'il répond.
vi.mock('@/native/keep-awake', () => ({
  isKeepScreenOnAvailable: () => true,
  setKeepScreenOn: async () => {},
}))

async function mountDetail(sections = [{ name: 'Corps', instructions: 'Rg 1\nRg 2' }], extra = {}, readerState = {}) {
  await db.patterns.clear(); await db.projects.clear()
  const pid = await db.patterns.add({ name: 'Écharpe', sections, ...extra })
  const prj = await db.projects.add({ name: 'Mon écharpe', patternId: pid, status: 'wip', readerState })
  const router = createTestRouter([
    { path: '/project/:id', name: 'project', component: ProjectDetailView },
    { path: '/project/:id/read', name: 'project-read', component: { template: '<div/>' } },
  ])
  router.push(`/project/${prj}?tab=sections`); await router.isReady()
  const w = mount(ProjectDetailView, { global: { plugins: [router, i18n, createPinia()] } })
  return { w, router }
}

describe('ProjectDetailView — onglet Sections unifié', () => {
  it('l\'interrupteur « écran allumé » est sur la fiche et bascule le réglage global', async () => {
    const { w } = await mountDetail()
    await vi.waitFor(() => expect(w.find('[data-test="keep-screen-switch"]').exists()).toBe(true), { timeout: 10000 })
    const settings = useSettingsStore()
    const avant = settings.keepScreenOn
    await w.find('[data-test="keep-screen-switch"]').trigger('click')
    await vi.waitFor(() => expect(settings.keepScreenOn).toBe(!avant), { timeout: 10000 })
  })

  it('affiche l\'aperçu reader (dérivé) et pas le formulaire de section manuelle', async () => {
    const { w } = await mountDetail()
    await vi.waitFor(() => expect(w.findAll('.rovw').length).toBeGreaterThan(0), { timeout: 10000 }) // aperçu reader présent
    expect(w.text()).not.toContain(fr.section.add)                // « + Ajouter une section » retiré
  })

  it('coche la case d’une section → la marque « Faite »', async () => {
    const { w } = await mountDetail()
    await vi.waitFor(() => expect(w.find('.rovw__done input').exists()).toBe(true), { timeout: 10000 })
    await w.find('.rovw__done input').setValue(true)
    // Le cochage traverse une écriture Dexie puis le re-render de l'aperçu : on attend le
    // badge « Faite », sa conséquence observable à l'écran, avant de lire quoi que ce soit.
    await vi.waitFor(() => expect(w.text()).toContain(fr.reader.sectionDone), { timeout: 10000 }) // badge « Faite »
  })

  it('une section répétée affiche ses exemplaires, une section simple rien', async () => {
    const reader = { sections: [
      { id: 'p', kind: 'pied', copies: 2, title: 'Pied', steps: [{ t: 'Rg 1' }] },
      { id: 'c', kind: 'corps', title: 'Corps', steps: [{ t: 'Rg 1' }] },
    ] }
    const { w } = await mountDetail(undefined, { reader }, { copyMode: 'simultaneous' })
    await vi.waitFor(() => expect(w.findAll('.rovw').length).toBe(2), { timeout: 10000 })
    const [pied, corps] = w.findAll('.rovw')
    expect(pied.find('.rovw__copies').text()).toBe(i18n.global.t('reader.copies.nTogether', { n: 2 }))
    expect(corps.find('.rovw__copies').exists()).toBe(false)
  })

  it('cocher la case ne navigue PAS vers le lecteur', async () => {
    const { w, router } = await mountDetail()
    await vi.waitFor(() => expect(w.find('.rovw__done input').exists()).toBe(true), { timeout: 10000 })
    await w.find('.rovw__done input').setValue(true)
    // Assertion NÉGATIVE : pour qu'elle prouve quelque chose, il faut avoir laissé le temps
    // d'une navigation parasite de partir. On attend donc que le cochage ait été traité
    // JUSQU'À L'ÉCRAN (badge « Faite » rendu), puis on lit la route — l'ancien
    // `setTimeout(40)` ne garantissait ni le traitement, ni la fenêtre d'observation.
    await vi.waitFor(() => expect(w.text()).toContain(fr.reader.sectionDone), { timeout: 10000 })
    expect(router.currentRoute.value.name).toBe('project')          // toujours sur la fiche
  })

  it('une section sans rang cochable n’a pas de case (guard v-if)', async () => {
    // 1 section avec rangs (cochable) + 1 section vide (diagramme, 0 rang cochable → total 0)
    const { w } = await mountDetail([
      { name: 'Corps', instructions: 'Rg 1\nRg 2' },
      { name: 'Schéma', instructions: '', isDiagram: true },
    ])
    // Attendre les DEUX tuiles rendues (pas la première venue) : c'est ce fait observable
    // qui rend la lecture des cases fiable — le guard v-if est alors évalué sur le rendu
    // complet, pas sur un aperçu encore en cours de montage.
    await vi.waitFor(() => expect(w.findAll('.rovw').length).toBe(2), { timeout: 10000 }) // les 2 tuiles s'affichent
    expect(w.findAll('.rovw__done').length).toBe(1)                // mais UNE seule case (section avec rangs)
  })
})

describe('ProjectDetailView — portée par taille', () => {
  const reader = {
    sizeLabels: ['S', 'M'],
    sections: [
      { id: 'm', title: 'Variante M', sizes: ['M'], steps: [{ t: 'Rg 1' }] },
      { id: 'c', title: 'Corps', steps: [{ t: 'Rg 1' }] },
    ],
  }

  it('la section d’une autre taille est atténuée, sans case, et dit sa portée', async () => {
    const { w } = await mountDetail(undefined, { reader }, { size: 0 })
    await vi.waitFor(() => expect(w.findAll('.rovw').length).toBe(2), { timeout: 10000 })
    const [out, corps] = w.findAll('.rovw')
    expect(out.classes()).toContain('rovw--out')
    expect(out.find('.rovw__done').exists()).toBe(false)
    expect(out.find('.rovw__pct').text()).toBe(i18n.global.t('reader.scope.badge', { sizes: 'M' }, 1))
    expect(corps.find('.rovw__done').exists()).toBe(true)
  })
})
