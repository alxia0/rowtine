// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import { SPLIT_QUERY } from '@/composables/useSplitReader'
import { LANDSCAPE_QUERY } from '@/composables/useLandscape'
import { db } from '@/db/db'
import i18n from '@/i18n'

// Harnais de montage ReaderView (copié de tests/unit/reader-split-pane.spec.js) : le mock
// vue-router est hoisté et propre à ce fichier ; une copie locale, commentée, est préférable
// à un import croisé qui casserait l'isolation entre specs.
const nav = vi.hoisted(() => ({
  route: { name: 'project-read', params: {}, query: {} },
  router: { push: vi.fn(), replace: vi.fn(), back: vi.fn() },
}))
vi.mock('vue-router', () => ({
  useRoute: () => nav.route,
  useRouter: () => nav.router,
}))
import ReaderView from '@/views/ReaderView.vue'

const mm0 = window.matchMedia
afterEach(() => {
  if (mm0) window.matchMedia = mm0
  else delete window.matchMedia
})

// Faux matchMedia indexé par requête : `etat` donne la valeur de chaque requête, les
// écouteurs sont gardés par requête pour simuler une rotation ou un redimensionnement.
function fakeMatchMedia({ split, landscape }) {
  const etat = { [SPLIT_QUERY]: split, [LANDSCAPE_QUERY]: landscape }
  const listeners = { [SPLIT_QUERY]: [], [LANDSCAPE_QUERY]: [] }
  window.matchMedia = vi.fn((q) => ({
    media: q,
    matches: !!etat[q],
    addEventListener: (_, cb) => listeners[q]?.push(cb),
    removeEventListener: () => {},
  }))
  return {
    fire: (q, m) => {
      etat[q] = m
      listeners[q].forEach((cb) => cb({ matches: m }))
    },
  }
}

// Patron à un diagramme (section `corps` avec un rang, puis une grille).
const READER = {
  sizeLabels: ['S', 'M'],
  sections: [
    { id: 'corps', title: 'Corps', steps: [{ id: 'corps#0', t: 'Monter 10 m.' }, { id: 'corps#1', t: 'Tricoter 2 rangs.' }] },
    { id: 'grille-dos', title: 'Grille dos', steps: [{ chart: true }], chart: { rows: 20, cols: 10, img: '/dos.png', repeat: '10 m × 20 rangs' } },
  ],
}

describe('carte du diagramme en paysage (classe reader--chart-wide)', () => {
  const wrappers = []
  function mountReader() {
    const w = mount(ReaderView, { global: { plugins: [createPinia(), i18n] } })
    wrappers.push(w)
    return w
  }
  async function settle() {
    for (let i = 0; i < 4; i++) {
      await flushPromises()
      await new Promise((r) => setTimeout(r))
    }
    await flushPromises()
  }

  beforeEach(async () => {
    setActivePinia(createPinia())
    nav.router.push.mockClear()
    nav.router.replace.mockClear()
    localStorage.clear()
    await db.open()
    await Promise.all(db.tables.map((t) => t.clear()))
    const patternId = await db.patterns.add({ name: 'Un diagramme', type: 'knitting', reader: READER })
    const projectId = await db.projects.add({ name: 'Projet test', technique: 'knitting', patternId })
    nav.route = { name: 'project-read', params: { id: String(projectId) }, query: {} }
  })
  afterEach(() => {
    while (wrappers.length) wrappers.pop().unmount()
  })

  it('portrait : aucune classe', async () => {
    fakeMatchMedia({ split: false, landscape: false })
    const w = mountReader()
    await settle()
    expect(w.find('.reader').exists()).toBe(true)
    expect(w.find('.reader').classes()).not.toContain('reader--chart-wide')
  })

  it('téléphone en paysage : la classe est posée', async () => {
    fakeMatchMedia({ split: false, landscape: true })
    const w = mountReader()
    await settle()
    expect(w.find('.reader').classes()).toContain('reader--chart-wide')
    expect(w.find('.reader').classes()).not.toContain('reader--split')
  })

  it('tablette en paysage, deux volets : pas de classe', async () => {
    fakeMatchMedia({ split: true, landscape: true })
    const w = mountReader()
    await settle()
    expect(w.find('.reader').classes()).toContain('reader--split')
    expect(w.find('.reader').classes()).not.toContain('reader--chart-wide')
    expect(w.find('.rpane').exists()).toBe(true)
  })

  it('deux volets décrochés : la classe est posée', async () => {
    fakeMatchMedia({ split: true, landscape: true })
    const w = mountReader()
    await settle()
    expect(w.find('.rpane').exists()).toBe(true)
    await w.find('.rchart-unpin').trigger('click')
    await settle()
    expect(w.find('.rpane').exists()).toBe(false)
    expect(w.find('.reader').classes()).toContain('reader--chart-wide')
  })

  it('rotation pendant la lecture : même carte, même étape, même progression', async () => {
    const mm = fakeMatchMedia({ split: false, landscape: false })
    const w = mountReader()
    await settle()
    // Premier rang coché : l'étape courante et le pourcentage ne sont pas triviaux.
    w.vm.toggleDone('corps#0')
    await settle()

    const carte = w.find('#rchart-grille-dos').element
    const courant = w.find('.rstep--cur').attributes('id')
    const pct = w.find('.rhdr__pct').text()
    expect(courant).toBe('rstep-corps#1')
    expect(w.find('.reader').classes()).not.toContain('reader--chart-wide')

    mm.fire(LANDSCAPE_QUERY, true)
    await settle()
    expect(w.find('.reader').classes()).toContain('reader--chart-wide')
    expect(w.find('#rchart-grille-dos').element).toBe(carte)
    expect(w.find('.rstep--cur').attributes('id')).toBe(courant)
    expect(w.find('.rhdr__pct').text()).toBe(pct)

    mm.fire(LANDSCAPE_QUERY, false)
    await settle()
    expect(w.find('.reader').classes()).not.toContain('reader--chart-wide')
    expect(w.find('#rchart-grille-dos').element).toBe(carte)
    expect(w.find('.rstep--cur').attributes('id')).toBe(courant)
    expect(w.find('.rhdr__pct').text()).toBe(pct)
  })
})
