// @vitest-environment jsdom
// La technique principale des Réglages (`settings.defaultTechnique`) est la valeur proposée
// d'office par chaque sélecteur crochet / tricot À LA CRÉATION : nouveau projet (ProjectEditView)
// et nouveau patron (PatternForm). Une fiche existante garde sa technique.
// Les valeurs viennent des constantes réelles (TECHNIQUES), pas de littéraux inventés ici.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import { db, setSetting } from '@/db/db'
import i18n from '@/i18n'
import { TECHNIQUES } from '@/constants/status'
import { useSettingsStore } from '@/stores/settings'

const nav = vi.hoisted(() => ({
  route: { params: {}, query: {} },
  router: { push: vi.fn(), replace: vi.fn(), back: vi.fn() },
}))
vi.mock('vue-router', () => ({ useRoute: () => nav.route, useRouter: () => nav.router }))

import ProjectEditView from '@/views/ProjectEditView.vue'
import PatternForm from '@/components/PatternForm.vue'

const [KNIT, CROCHET] = TECHNIQUES

async function waitHydrated(w) {
  await flushPromises()
  await vi.waitFor(() => expect(w.vm.hydrating).toBe(false), { timeout: 2000 })
  await flushPromises()
}

function selected(w) {
  const on = w.findAll('.toggle__opt--on').map((b) => b.text())
  return TECHNIQUES.filter((tech) => on.includes(i18n.global.t(`technique.${tech}`)))
}

async function mountProject(technique) {
  if (technique) await setSetting('defaultTechnique', technique)
  return mount(ProjectEditView, { global: { plugins: [createPinia(), i18n] } })
}

beforeEach(async () => {
  setActivePinia(createPinia())
  nav.route.params = {}
  nav.route.query = {}
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('nouveau projet : technique présélectionnée = réglage', () => {
  it('réglage crochet : crochet coché', async () => {
    const w = await mountProject(CROCHET)
    await waitHydrated(w)
    expect(selected(w)).toEqual([CROCHET])
  })

  it('réglage tricot : tricot coché (inchangé)', async () => {
    const w = await mountProject(KNIT)
    await waitHydrated(w)
    expect(selected(w)).toEqual([KNIT])
  })

  it('réglage crochet, patron de tricot choisi : la technique du patron l\'emporte', async () => {
    const pid = await db.patterns.add({ name: 'Bonnet', type: KNIT })
    nav.route.query = { pattern: String(pid) }
    const w = await mountProject(CROCHET)
    await waitHydrated(w)
    expect(selected(w)).toEqual([KNIT])
  })

  it('réglage crochet, tricot choisi À LA MAIN puis patron de crochet : le patron l\'emporte comme avant', async () => {
    const pid = await db.patterns.add({ name: 'Napperon', type: CROCHET })
    const w = await mountProject(CROCHET)
    await waitHydrated(w)
    const knitBtn = w.findAll('.toggle__opt').find((b) => b.text() === i18n.global.t(`technique.${KNIT}`))
    await knitBtn.trigger('click')
    expect(selected(w)).toEqual([KNIT])
    w.vm.patternSel = String(pid)
    await flushPromises()
    expect(selected(w)).toEqual([CROCHET])
  })

  it('projet existant de tricot, réglage crochet : la fiche garde tricot', async () => {
    const id = await db.projects.add({ name: 'Pull', technique: KNIT, status: 'wip' })
    nav.route.params = { id: String(id) }
    const w = await mountProject(CROCHET)
    await waitHydrated(w)
    expect(selected(w)).toEqual([KNIT])
  })
})

describe('édition : changer de patron après le chargement (comportement d\'avant le lot)', () => {
  it('projet crochet existant, patron de tricot choisi : garde crochet', async () => {
    const pid = await db.patterns.add({ name: 'Bonnet', type: KNIT })
    const id = await db.projects.add({ name: 'Napperon', technique: CROCHET, status: 'wip' })
    nav.route.params = { id: String(id) }
    const w = await mountProject(KNIT)
    await waitHydrated(w)
    w.vm.patternSel = String(pid)
    await flushPromises()
    expect(selected(w)).toEqual([CROCHET])
  })

  it('projet tricot existant, réglage crochet, patron de crochet choisi : passe à crochet', async () => {
    const pid = await db.patterns.add({ name: 'Napperon', type: CROCHET })
    const id = await db.projects.add({ name: 'Pull', technique: KNIT, status: 'wip' })
    nav.route.params = { id: String(id) }
    const w = await mountProject(CROCHET)
    await waitHydrated(w)
    w.vm.patternSel = String(pid)
    await flushPromises()
    expect(selected(w)).toEqual([CROCHET])
  })
})

describe('nouveau patron : technique présélectionnée = réglage', () => {
  function mountPattern(technique, initial = null) {
    const pinia = createPinia()
    setActivePinia(pinia)
    useSettingsStore(pinia).defaultTechnique = technique
    return mount(PatternForm, { props: { initial, submitLabel: 'ok' }, global: { plugins: [pinia, i18n] } })
  }

  it('réglage crochet : crochet coché', () => {
    expect(selected(mountPattern(CROCHET))).toEqual([CROCHET])
  })

  it('réglage tricot : tricot coché (inchangé)', () => {
    expect(selected(mountPattern(KNIT))).toEqual([KNIT])
  })

  it('patron existant de tricot, réglage crochet : la fiche garde tricot', () => {
    expect(selected(mountPattern(CROCHET, { name: 'Pull', type: KNIT }))).toEqual([KNIT])
  })
})

// --- Écrans de consultation ouverts sur la technique principale (même réglage, une seule source) ---
import NeedleGaugeView from '@/views/NeedleGaugeView.vue'
import StitchMemoView from '@/views/StitchMemoView.vue'
import ToolEditView from '@/views/ToolEditView.vue'
import { TOOL_TYPES, TOOL_TYPE_ORDER } from '@/constants/tools'
import { CRAFTS } from '@/content/stitch-memo/catalog'

function pinaWith(technique) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSettingsStore(pinia).defaultTechnique = technique
  return pinia
}

describe('calculateur d\'aiguilles : technique ouverte = réglage', () => {
  const mountGauge = (tech) => mount(NeedleGaugeView, { global: { plugins: [pinaWith(tech), i18n], stubs: { AppHeader: true, FieldHelp: true } } })
  it('réglage crochet : crochet coché', () => expect(selected(mountGauge(CROCHET))).toEqual([CROCHET]))
  it('réglage tricot : tricot coché', () => expect(selected(mountGauge(KNIT))).toEqual([KNIT]))
})

describe('mémo des points : onglet ouvert = réglage', () => {
  const mountMemo = (tech) => mount(StitchMemoView, { global: { plugins: [pinaWith(tech), i18n], stubs: { AppHeader: true } } })
  const openTab = (w) => CRAFTS.filter((c) => w.findAll('[role="tab"]').some((b) => b.attributes('aria-selected') === 'true' && b.text() === i18n.global.t(`stitchMemo.craft.${c}`)))
  it('réglage crochet : onglet crochet', () => expect(openTab(mountMemo(CROCHET))).toEqual([CROCHET]))
  it('réglage tricot : onglet tricot', () => expect(openTab(mountMemo(KNIT))).toEqual([KNIT]))
})

describe('ajout d\'outil : catégorie des crochets présélectionnée si technique crochet', () => {
  const HOOK_TYPES = TOOL_TYPE_ORDER.filter((k) => TOOL_TYPES[k].category === TOOL_TYPES.standard.category)
  async function mountTool(tech, { id = null } = {}) {
    nav.route.params = id ? { id: String(id) } : {}
    nav.route.query = {}
    const w = mount(ToolEditView, { global: { plugins: [pinaWith(tech), i18n], stubs: { AppIcon: true, AppHeader: true } } })
    await flushPromises()
    return w
  }
  const on = (w) => w.findAll('.typebtn--on').map((b) => b.attributes('data-test').replace('type-', ''))
  it('réglage crochet, création : un type de la catégorie crochets est choisi', async () => {
    const w = await mountTool(CROCHET)
    expect(on(w)).toHaveLength(1)
    expect(HOOK_TYPES).toContain(on(w)[0])
  })
  it('réglage tricot, création : aucun type présélectionné (inchangé)', async () => {
    expect(on(await mountTool(KNIT))).toEqual([])
  })
  it('réglage crochet, édition d\'un tricot : la fiche garde son type', async () => {
    const id = await db.tools.add({ ...(await import('@/stores/tools')).emptyTool('circular'), sizeMm: 4 })
    expect(on(await mountTool(CROCHET, { id }))).toEqual(['circular'])
  })
})
