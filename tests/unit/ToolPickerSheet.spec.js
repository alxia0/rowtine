// @vitest-environment jsdom
// Feuille « Choisir des outils » : prises de câble seul (sans taille) d'un kit, à côté des tailles.
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import ToolPickerSheet from '@/components/ToolPickerSheet.vue'
import { createTestI18n } from './helpers/i18n-router'
import { emptyTool } from '@/stores/tools'
import { cableValue } from '@/utils/tool-list'

const i18n = createTestI18n()
const t = i18n.global.t

// Kit de test : 2 tailles, câbles 80 S, 60 L et un second 80 S (deux exemplaires).
const kit = {
  ...emptyTool('interchangeable'),
  id: 7,
  brand: 'ChiaoGoo',
  kitSizes: [4, 5],
  kitCables: [{ cm: 80, join: 's' }, { cm: 80, join: 's' }, { cm: 60, join: 'l' }],
}
// Garde de jeu de données : le kit doit offrir deux couples de câbles distincts.
if (kit.type !== 'interchangeable' || kit.kitCables.length !== 3) throw new Error('jeu de données invalide')

const mountSheet = (props = {}) =>
  mount(ToolPickerSheet, {
    props: { open: true, tools: [kit], requestedMm: [4], selected: [], selectedPicks: [], projects: [], projectId: 1, ...props },
    global: { plugins: [i18n], stubs: { AppIcon: true, Transition: false } },
  })
const cableBox = (w, value) => w.find(`[data-test="tool-picker-kit-cable"][data-value="${value}"]`)
const cableInput = (w, value) => cableBox(w, value).find('input')
const sizeInput = (w, mm) => w.find(`[data-test="tool-picker-kit-size"][data-value="${mm}"] input`)
const saved = (w) => w.emitted('save').at(-1)[0]

describe('ToolPickerSheet : câbles d un kit', () => {
  it('une case par couple (longueur, diamètre), titre de section dit', () => {
    const w = mountSheet()
    const values = w.findAll('[data-test="tool-picker-kit-cable"]').map((b) => b.attributes('data-value'))
    expect([...values].sort()).toEqual([cableValue({ cm: 60, join: 'l' }), cableValue({ cm: 80, join: 's' })].sort())
    expect(cableBox(w, '80|s').text()).toContain('80 cm S')
    expect(w.find('[data-test="tool-picker-kit-cables"]').text()).toContain(t('tools.picker.cables'))
  })

  it('cocher un câble sans taille puis enregistrer émet une prise sans taille', async () => {
    const w = mountSheet()
    await cableInput(w, '80|s').setValue(true)
    await w.find('[data-test="tool-picker-save"]').trigger('click')
    expect(saved(w).kitPicks).toEqual([{ toolId: 7, sizeMm: null, cableCm: 80, cableJoin: 's' }])
  })

  it('décocher retire la prise', async () => {
    const w = mountSheet({ selectedPicks: [{ toolId: 7, sizeMm: null, cableCm: 60, cableJoin: 'l' }] })
    await cableInput(w, '60|l').setValue(false)
    await w.find('[data-test="tool-picker-save"]').trigger('click')
    expect(saved(w).kitPicks).toEqual([])
  })

  it('rouverte avec une prise câble seul : la case est cochée, aucune taille cochée', () => {
    const w = mountSheet({ selectedPicks: [{ toolId: 7, sizeMm: null, cableCm: 60, cableJoin: 'l' }] })
    expect(cableInput(w, '60|l').element.checked).toBe(true)
    expect(cableInput(w, '80|s').element.checked).toBe(false)
    expect(sizeInput(w, 4).element.checked).toBe(false)
    expect(sizeInput(w, 5).element.checked).toBe(false)
  })

  it('une prise câble seul ne coche pas la taille 0 ni ne se confond avec une taille + câble', async () => {
    const w = mountSheet({ selectedPicks: [{ toolId: 7, sizeMm: 4, cableCm: 80, cableJoin: 's' }] })
    expect(cableInput(w, '80|s').element.checked).toBe(false)
    await cableInput(w, '80|s').setValue(true)
    await w.find('[data-test="tool-picker-save"]').trigger('click')
    expect(saved(w).kitPicks).toEqual([
      { toolId: 7, sizeMm: 4, cableCm: 80, cableJoin: 's' },
      { toolId: 7, sizeMm: null, cableCm: 80, cableJoin: 's' },
    ])
  })

  it('câble pris par un autre projet en cours : signalé ; son propre projet ne l est pas', () => {
    const projects = [
      { id: 2, name: 'Bonnet', status: 'wip', kitPicks: [{ toolId: 7, sizeMm: null, cableCm: 60, cableJoin: 'l' }] },
      { id: 1, name: 'Moi', status: 'wip', kitPicks: [{ toolId: 7, sizeMm: null, cableCm: 80, cableJoin: 's' }] },
    ]
    const w = mountSheet({ projects })
    expect(cableBox(w, '60|l').text()).toContain(t('tools.picker.takenBy', { name: 'Bonnet' }))
    expect(cableBox(w, '80|s').text()).not.toContain(t('tools.picker.takenBy', { name: 'Moi' }))
  })

  it('ancien comportement : taille cochée avec son menu de câble, inchangé', async () => {
    const w = mountSheet()
    await sizeInput(w, 4).setValue(true)
    const select = w.find('select')
    expect(select.exists()).toBe(true)
    await select.setValue('80|s')
    await w.find('[data-test="tool-picker-save"]').trigger('click')
    expect(saved(w).kitPicks).toEqual([{ toolId: 7, sizeMm: 4, cableCm: 80, cableJoin: 's' }])
  })

  it('prise câble seul d un kit absent de la liste (corbeille) : conservée à l enregistrement', async () => {
    const w = mountSheet({ tools: [], selectedPicks: [{ toolId: 99, sizeMm: null, cableCm: 80, cableJoin: 's' }] })
    await w.find('[data-test="tool-picker-save"]').trigger('click')
    expect(saved(w).kitPicks).toEqual([{ toolId: 99, sizeMm: null, cableCm: 80, cableJoin: 's' }])
  })

  it('un kit sans câbles n a pas de section de câbles', () => {
    const w = mountSheet({ tools: [{ ...kit, kitCables: [] }] })
    expect(w.find('[data-test="tool-picker-kit-cables"]').exists()).toBe(false)
  })
})
