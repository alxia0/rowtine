// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { ICONS, hasIcon } from '@/utils/icons'
describe('icons — nouvelles entrées barre éditeur', () => {
  it('checkbox/counter/note/text/image existent', () => {
    for (const n of ['checkbox', 'counter', 'note', 'text', 'image']) {
      expect(hasIcon(n)).toBe(true)
      expect(ICONS[n].body).toContain('<path')
    }
  })
  it("move existe (bouton « Déplacer » de l'assistant de calage radial)", () => {
    expect(hasIcon('move')).toBe(true)
    expect(ICONS.move.body).toContain('<path')
  })
  it('crop existe (bouton « Recadrer la photo » de la visionneuse)', () => {
    expect(hasIcon('crop')).toBe(true)
    expect(ICONS.crop.body).toContain('<path')
  })
  it("repeat existe (puce d'exemplaires des sections répétables)", () => {
    expect(hasIcon('repeat')).toBe(true)
    expect(ICONS.repeat.body).toContain('<path')
  })
})

// Les quatre types gants et moufles : chacun a son icône-ligne (jamais d'emoji), rendue par <AppIcon>.
describe('icons — types gants et moufles', () => {
  const HAND = ['main', 'pouce', 'doigts', 'poignet']
  it('chaque type de section (SECTION_KINDS) a une icône du registre, avec un tracé', async () => {
    const { SECTION_KINDS } = await import('../../src/utils/section-kinds')
    for (const { key } of SECTION_KINDS) {
      expect(hasIcon(key), `icône manquante pour « ${key} »`).toBe(true)
      expect(ICONS[key].body, key).toMatch(/<path|<rect|<circle|<ellipse/)
    }
  })
  it('main, pouce, doigts et poignet ont une icône à tracé, sans emoji', () => {
    for (const k of HAND) {
      expect(hasIcon(k), k).toBe(true)
      expect(ICONS[k].body, k).toContain('<path')
      expect(ICONS[k].body, k).not.toMatch(/\p{Extended_Pictographic}/u)
    }
  })
  it('les quatre types gants se rendent en <svg> via AppIcon (pas le repli pelote)', async () => {
    const { mount } = await import('@vue/test-utils')
    const AppIcon = (await import('../../src/components/AppIcon.vue')).default
    const pelote = mount(AppIcon, { props: { name: 'pelote' } }).html()
    for (const k of HAND) {
      const w = mount(AppIcon, { props: { name: k } })
      expect(w.find('svg').exists(), k).toBe(true)
      expect(w.html(), k).not.toBe(pelote)
    }
  })
})

describe('icons — types d’outils', () => {
  it('chaque type d’outil a une icône du registre', async () => {
    const { TOOL_TYPES } = await import('@/constants/tools')
    for (const def of Object.values(TOOL_TYPES)) expect(hasIcon(def.icon)).toBe(true)
  })
  it('le câble a sa propre icône, distincte de la circulaire', async () => {
    const { TOOL_TYPES } = await import('@/constants/tools')
    expect(TOOL_TYPES.cable.icon).toBe('tool-cable')
    expect(ICONS['tool-cable'].body).not.toBe(ICONS['tool-circular'].body)
  })
})

describe('icons — favori des laines', () => {
  it('heart et heartFilled existent, la version pleine remplit le tracé', () => {
    for (const n of ['heart', 'heartFilled']) {
      expect(hasIcon(n)).toBe(true)
      expect(ICONS[n].body).toContain('<path')
    }
    expect(ICONS.heartFilled.body).toContain('fill="currentColor"')
    expect(ICONS.heart.body).not.toContain('fill="currentColor"')
  })
})
