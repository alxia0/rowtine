// Import PDF : un titre de portée hérite du type de la partie de travail précédente (spec 2026-12-18, T8).
import { describe, it, expect } from 'vitest'
import { buildReaderFromPages } from '@/utils/pdf-import/assemble'

const L = (text, o = {}) => ({ text, size: 10, bold: false, y: 0, ...o })
const T = (text) => L(text, { bold: true, size: 14 })
const run = (...blocks) => buildReaderFromPages([[
  L('Pull Exemple', { size: 24 }),
  L('Tailles : S (M) L (XL)'),
  T('Corps'),
  L('Rang 1 : monter 104 (108) 112 (116) m.'),
  ...blocks.flatMap(([title, row]) => [T(title), L(row)]),
]], { fileName: 'pull.pdf' })
const find = (r, title) => r.reader.sections.find((s) => s.title === title)

describe('héritage du type par un titre de portée', () => {
  it('un titre de portée hérite du type de la partie précédente, pas un titre illisible', () => {
    expect(find(run(['Sizes M and XL', 'Rang 2 : tric.']), 'Sizes M and XL').kind).toBe('corps')
    expect(find(run(['Size 6XL', 'Rang 2 : tric.']), 'Size 6XL').kind).not.toBe('corps')
  })

  // Mesure du corpus : hériter d'un type sans cases (diagramme, infos) changeait des rangs en notes.
  it('n’hérite pas d’une partie sans cases à cocher', () => {
    const r = run(['Diagramme A', 'Lire de droite à gauche.'], ['Sizes M and XL', 'Rang 2 : tric.'])
    expect(find(r, 'Diagramme A').kind).toBe('diagramme')
    expect(find(r, 'Sizes M and XL').kind).not.toBe('diagramme')
  })
})
