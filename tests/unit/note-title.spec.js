// Règle 4 (Creamohne p5 à p7, p4) : une note « **Chart-E** » est un titre de
// section sauvé par l'import ; on l'affiche en gras sans astérisques, le texte
// stocké et le patron.md restent inchangés.
// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { boldTitleOf } from '@/utils/note-title'
import ReaderLine from '@/components/ReaderLine.vue'
import { readerToMdFragment, mdFragmentToReader } from '@/utils/pattern-md/fragment'

describe('boldTitleOf', () => {
  it('rend le texte intérieur pour un texte entier en gras', () => {
    expect(boldTitleOf('**Chart-E**')).toBe('Chart-E')
    expect(boldTitleOf('  **CHART B1**  ')).toBe('CHART B1')
  })
  it('rend null pour tout autre texte', () => {
    expect(boldTitleOf('*k1, p1* to end')).toBeNull()
    expect(boldTitleOf('**a** and **b**')).toBeNull()
    expect(boldTitleOf('****')).toBeNull()
    expect(boldTitleOf('Work **3** times')).toBeNull()
    expect(boldTitleOf('')).toBeNull()
    expect(boldTitleOf(undefined)).toBeNull()
  })
})

describe('ReaderLine : note titre en gras', () => {
  it('rend « Chart-E » en gras, sans astérisque', () => {
    const w = mount(ReaderLine, { props: { line: { t: '**Chart-E**', note: true } } })
    expect(w.text()).toBe('Chart-E')
    expect(w.text()).not.toContain('*')
    expect(w.find('strong').exists()).toBe(true)
    expect(w.find('strong').text()).toBe('Chart-E')
  })
  it('laisse une autre note inchangée', () => {
    const w = mount(ReaderLine, { props: { line: { t: '*k1, p1*', note: true } } })
    expect(w.text()).toBe('*k1, p1*')
    expect(w.find('strong').exists()).toBe(false)
  })
  it('ne touche pas une ligne qui n’est pas une note', () => {
    const w = mount(ReaderLine, { props: { line: { t: '**Chart-E**' } } })
    expect(w.text()).toBe('**Chart-E**')
  })
})

describe('patron.md', () => {
  it('garde **Chart-E** à l’aller-retour', () => {
    const reader = {
      sizeLabels: ['Taille unique'],
      sections: [{ id: 'devant', kind: 'corps', title: 'Devant', steps: [{ t: '**Chart-E**', note: true }, { t: 'Rang 1 : 10 m' }] }],
      reference: null,
    }
    const frag = readerToMdFragment(reader)
    expect(frag).toContain('> **Chart-E**')
    const { reader: back } = mdFragmentToReader(frag, reader)
    const note = back.sections[0].steps.find((s) => s.note)
    expect(note.t).toBe('**Chart-E**')
  })
})
