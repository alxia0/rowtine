// @vitest-environment jsdom
// Événements du calendrier sur la carte : bandes en bas de case, détail au toucher, deux émissions
// (modifier / ajouter). Les assertions portent sur ce que la carte REND (texte français rendu,
// classes, éléments), pas sur des clés.
import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import i18n from '@/i18n'
import StatsHeatmap from '@/components/StatsHeatmap.vue'
import { buildWindow, buildGrid, sessionsByDay, sessionsByDayAndProject } from '@/utils/stats-grid'
import { eventsByDay } from '@/utils/events'

const REF = new Date(2026, 6, 15, 10, 0, 0) // mercredi 15 juillet 2026

beforeEach(() => {
  i18n.global.locale.value = 'fr'
})

function sess(ymd, durationSec, projectId = 1) {
  const [y, m, d] = ymd.split('-').map(Number)
  return { projectId, sectionId: null, date: new Date(y, m - 1, d, 12).toISOString(), durationSec, rowsDone: 0 }
}
function dayProjectsFrom(sessions) {
  const out = {}
  for (const [day, byProject] of sessionsByDayAndProject(sessions)) {
    out[day] = [...byProject.entries()].map(([projectId, { seconds, count }]) => ({ projectId, name: `Projet ${projectId}`, orphan: false, seconds, count }))
  }
  return out
}
const ev = (id, title, startDay, endDay, note = '') => ({ id, title, note, startDay, endDay })

function monter(rawEvents, { sessions = [], withProp = true } = {}) {
  const win = buildWindow(REF, 'quarter', 1)
  const grid = buildGrid(win, sessionsByDay(sessions))
  const props = { grid, locale: 'fr', dayProjects: dayProjectsFrom(sessions) }
  if (withProp) props.events = eventsByDay(rawEvents, win.startDay, win.endDay)
  return { w: mount(StatsHeatmap, { global: { plugins: [i18n] }, props }), win }
}
const cell = (w, day) => w.find(`[data-day="${day}"]`)
const bands = (w, day) => cell(w, day).findAll('[data-test="heat-event"]')

describe('StatsHeatmap : événements', () => {
  it('sans événement, aucune bande et rendu identique à la prop absente', () => {
    const sans = monter([], { withProp: false }).w
    const vide = monter([]).w
    expect(sans.findAll('[data-test="heat-event"]')).toHaveLength(0)
    expect(vide.html()).toBe(sans.html())
  })

  it('un événement de 3 jours : 3 cases bandées, début et fin sur la première et la dernière seulement', () => {
    const { w } = monter([ev(1, 'Voyage', '2026-07-13', '2026-07-15')])
    expect(w.findAll('[data-test="heat-event"]')).toHaveLength(3)
    const b1 = bands(w, '2026-07-13')[0]
    const b2 = bands(w, '2026-07-14')[0]
    const b3 = bands(w, '2026-07-15')[0]
    expect(b1.classes()).toContain('heat-event--start')
    expect(b1.classes()).not.toContain('heat-event--end')
    expect(b2.classes()).not.toContain('heat-event--start')
    expect(b2.classes()).not.toContain('heat-event--end')
    expect(b3.classes()).toContain('heat-event--end')
    expect(b3.classes()).not.toContain('heat-event--start')
    expect(bands(w, '2026-07-16')).toHaveLength(0)
  })

  it("la bande ne touche ni au niveau d'intensité ni aux classes de fond de la case", () => {
    const sessions = [sess('2026-07-14', 5400)]
    const avant = monter([], { sessions }).w
    const apres = monter([ev(1, 'Voyage', '2026-07-13', '2026-07-15')], { sessions }).w
    const a = cell(avant, '2026-07-14')
    const b = cell(apres, '2026-07-14')
    expect(b.attributes('data-level')).toBe(a.attributes('data-level'))
    expect(b.attributes('data-level')).toBe('3')
    expect(b.classes()).toEqual(a.classes())
  })

  it('deux événements le même jour : deux bandes', () => {
    const { w } = monter([ev(1, 'Voyage', '2026-07-14', '2026-07-14'), ev(2, 'Déménagement', '2026-07-14', '2026-07-14')])
    expect(bands(w, '2026-07-14')).toHaveLength(2)
  })

  it('au plus 3 bandes dessinées, le nombre exact reste dans le libellé', () => {
    const many = [1, 2, 3, 4].map((i) => ev(i, `E${i}`, '2026-07-14', '2026-07-14'))
    const { w } = monter(many)
    expect(bands(w, '2026-07-14')).toHaveLength(3)
    expect(cell(w, '2026-07-14').attributes('aria-label')).toContain('4 événements')
  })

  it('toucher la case : liste des deux titres, la liste des projets du jour reste présente', async () => {
    const { w } = monter([ev(1, 'Voyage', '2026-07-14', '2026-07-14'), ev(2, 'Déménagement', '2026-07-14', '2026-07-14')], {
      sessions: [sess('2026-07-14', 3600)],
    })
    expect(w.find('[data-test="heat-event-list"]').exists()).toBe(false)
    await cell(w, '2026-07-14').trigger('click')
    const list = w.find('[data-test="heat-event-list"]')
    expect(list.exists()).toBe(true)
    expect(list.text()).toContain('Voyage')
    expect(list.text()).toContain('Déménagement')
    expect(w.find('.hm__day-projects').exists()).toBe(true)
    expect(w.find('.hm__day-projects').text()).toContain('Projet 1')
  })

  it('une case sans séance mais avec événement est sélectionnable', async () => {
    const { w } = monter([ev(1, 'Voyage', '2026-07-14', '2026-07-14')])
    expect(cell(w, '2026-07-14').element.tagName).toBe('BUTTON')
    await cell(w, '2026-07-14').trigger('click')
    expect(cell(w, '2026-07-14').classes()).toContain('hm__cell--selected')
    expect(w.find('[data-test="heat-event-list"]').text()).toContain('Voyage')
  })

  it("le libellé accessible dit le nombre d'événements en français rendu", () => {
    const { w } = monter([ev(1, 'Voyage', '2026-07-14', '2026-07-14'), ev(2, 'Autre', '2026-07-15', '2026-07-16')])
    expect(cell(w, '2026-07-14').attributes('aria-label')).toContain('1 événement')
    expect(cell(w, '2026-07-14').attributes('aria-label')).not.toContain('événements')
    const w2 = monter([ev(1, 'A', '2026-07-14', '2026-07-14'), ev(2, 'B', '2026-07-14', '2026-07-14')]).w
    expect(cell(w2, '2026-07-14').attributes('aria-label')).toContain('2 événements')
    expect(cell(w2, '2026-07-14').attributes('aria-label')).not.toMatch(/stats\.heatmap/)
    // un jour sans événement garde sa phrase d'avant
    expect(cell(w2, '2026-07-13').attributes('aria-label')).not.toContain('événement')
  })

  it('le détail dit la période en mots au-delà d un jour, et la note', async () => {
    const { w } = monter([ev(1, 'Voyage', '2026-07-13', '2026-07-15', 'Chez Anne'), ev(2, 'Un jour', '2026-07-14', '2026-07-14')])
    await cell(w, '2026-07-14').trigger('click')
    const lines = w.findAll('[data-test="heat-event-list"] button')
    const voyage = lines.find((l) => l.text().includes('Voyage'))
    const unJour = lines.find((l) => l.text().includes('Un jour'))
    expect(voyage.text()).toContain('13/07/2026')
    expect(voyage.text()).toContain('15/07/2026')
    expect(voyage.text()).toContain('Chez Anne')
    expect(unJour.text()).not.toContain('14/07/2026')
  })

  it("émet edit-event avec l'identifiant, et add-event avec le jour sélectionné", async () => {
    const { w } = monter([ev(7, 'Voyage', '2026-07-14', '2026-07-14')])
    expect(w.find('[data-test="heat-event-add"]').exists()).toBe(false)
    await cell(w, '2026-07-14').trigger('click')
    await w.find('[data-test="heat-event-list"] button').trigger('click')
    expect(w.emitted('edit-event')).toEqual([[7]])
    await w.find('[data-test="heat-event-add"]').trigger('click')
    expect(w.emitted('add-event')).toEqual([['2026-07-14']])
    expect(w.find('[data-test="heat-event-add"]').text()).toBe('Ajouter un événement ce jour')
  })

  it("add-event existe aussi pour un jour sans événement", async () => {
    const { w } = monter([])
    await cell(w, '2026-07-10').trigger('click')
    await w.find('[data-test="heat-event-add"]').trigger('click')
    expect(w.emitted('add-event')).toEqual([['2026-07-10']])
  })

  it('un événement commencé avant la fenêtre : pas de début sur la première case visible', () => {
    const { w, win } = monter([ev(1, 'Long', '2026-01-01', '2026-07-10')])
    const first = bands(w, win.startDay)[0]
    expect(first).toBeTruthy()
    expect(first.classes()).not.toContain('heat-event--start')
  })
})
