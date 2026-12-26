import { describe, it, expect } from 'vitest'
import { findFigureLabels } from '@/utils/pdf-import/figure-labels'
import { stripBoilerplate } from '@/utils/pdf-import/boilerplate'
import { buildReaderFromPages } from '@/utils/pdf-import/assemble'

// Structure de la page 6 de Salty Days Sweater (textes inventés) : un schéma dont les étiquettes sont écrites
// comme du texte (petit corps, éparpillées, la plupart obliques), puis le vrai titre de la partie, calé sur la
// marge, suivi de ses rangs.
const MARGIN = 53.4
const L = (text, y, o = {}) => {
  const { x = MARGIN, ...rest } = o
  return { text, size: 9.49, bold: false, y, parts: [{ x, text }], ...rest }
}
const BODY = (y, n) => [
  L('Pick up and knit 30 sts along the left edge, from the neck to the armhole.', y),
  ...Array.from({ length: n }, (_, i) => L(`Row ${i + 1} (WS): P2, *k2, p1* to last 4 sts, k2, p2.`, y - 30 - i * 15)),
]
const labelCluster = (extra = {}) => [
  L('RIGHT FRONT', 753, { x: 318, size: 5.9, oblique: true }),
  L('HEM EDGE', 744, { x: 277, size: 5.2 }),
  L('RIGHT SHOULDER', 741, { x: 313, size: 4.55, oblique: true }),
  L('LEFT FRONT', 732, { x: 220, size: 5.9, oblique: true }),
  L('LEFT SHOULDER', 723, { x: 232, size: 4.55, oblique: true }),
  L('UPPER YOKE', 708, { x: 254, size: 12.8, ...extra }),
]
const figurePage = () => [
  L('Sample Pullover', 802, { size: 20.8, x: 201 }),
  ...labelCluster(),
  L('LEFT FRONT', 599, { size: 13.48 }),
  ...BODY(560, 6),
]
const rightFrontPage = () => [
  L('Sample Pullover', 802, { size: 20.8, x: 201 }),
  L('RIGHT FRONT', 760, { size: 13.48 }),
  ...BODY(720, 6),
]
const backPage = () => [
  L('Sample Pullover', 802, { size: 20.8, x: 201 }),
  L('SECTION 4:', 756, { size: 10.49 }),
  L('Row 1 (RS): K to end.', 724),
  L('Row 2 (WS): K to end.', 709),
  L('Row 3 (RS): K to end.', 694),
  L('The back yoke is now complete, cut yarn and place the sts on hold while shaping the front yoke next.', 664),
]
const cover = () => [L('Sample Pullover', 734, { size: 33, x: 137 }), L('A relaxed pullover worked top down in the round.', 300)]

describe('findFigureLabels : étiquettes éparpillées autour d’un schéma', () => {
  it('reconnaît la grappe de six étiquettes, et elle seule', () => {
    const page = figurePage()
    const found = findFigureLabels(page)
    expect([...found].map((l) => l.text).sort()).toEqual(
      ['HEM EDGE', 'LEFT FRONT', 'LEFT SHOULDER', 'RIGHT FRONT', 'RIGHT SHOULDER', 'UPPER YOKE'])
    // le vrai titre « LEFT FRONT » (calé sur la marge) n'en est pas
    const title = page.find((l) => l.size === 13.48)
    expect(found.has(title)).toBe(false)
  })

  it('un schéma de parties numérotées (grand corps) : ses étiquettes et ses numéros partent', () => {
    const page = [
      ...BODY(700, 3),
      L('YOKE + BODY', 560, { x: 250, size: 13 }), L('1', 545, { x: 202, size: 12.6 }), L('3 2', 520, { x: 178, size: 12.6 }),
      L('4', 505, { x: 418, size: 12.6 }), L('SLEEVES', 495, { x: 66, size: 13 }), L('1', 480, { x: 77, size: 12.6 }),
      L('2', 470, { x: 66, size: 12.6 }), L('3', 460, { x: 54.6, size: 12.6 }),
    ]
    expect([...findFigureLabels(page)].map((l) => l.text)).toEqual(['YOKE + BODY', '1', '3 2', '4', 'SLEEVES', '1', '2', '3'])
  })

  it('des légendes de diagrammes au même corps que le texte (« LEFT SLEEVE / ONLY SIZES ») : gardées', () => {
    const page = [
      ...BODY(700, 3),
      L('LEFT SLEEVE', 600, { x: 107 }), L('SIZES ONLY', 590, { x: 97 }), L('BACK CONTINUED', 580, { x: 242 }),
      L('SIZES ONLY', 570, { x: 246 }), L('RIGHT SLEEVE', 560, { x: 404 }), L('SIZES ONLY', 550, { x: 397 }),
    ]
    expect(findFigureLabels(page).size).toBe(0)
  })

  it('un tableau de couleurs (« COULEUR / A1 / 7 ») : gardé', () => {
    const rows = []
    for (let i = 0; i < 6; i++) {
      const dx = [0, 190, 285][i % 3]
      rows.push(L('COLOUR', 600 - i * 30, { x: 108 + dx }), L(`A${i + 1}`, 590 - i * 30, { x: 85 + dx }), L(`${7 + i}`, 580 - i * 30, { x: 126 + dx }))
    }
    expect(findFigureLabels([...BODY(700, 3), ...rows]).size).toBe(0)
  })

  it('une suite de titres courts calés sur la marge n’est pas une grappe', () => {
    const page = [
      ...BODY(700, 3),
      L('BODY', 600), L('SLEEVES', 585), L('COLLAR', 570), L('FINISHING', 555), L('ASSEMBLY', 540),
    ]
    expect(findFigureLabels(page).size).toBe(0)
  })

  it('trois étiquettes seulement : gardées', () => {
    const page = [...BODY(700, 3), L('RIGHT FRONT', 600, { x: 300 }), L('HEM EDGE', 590, { x: 250 }), L('LEFT FRONT', 580, { x: 200 })]
    expect(findFigureLabels(page).size).toBe(0)
  })

  it('quatre étiquettes sur trois colonnes seulement : gardées', () => {
    const page = [
      ...BODY(700, 3),
      L('RIGHT FRONT', 600, { x: 300 }), L('HEM EDGE', 590, { x: 302 }), L('LEFT FRONT', 580, { x: 200 }), L('LEFT SHOULDER', 570, { x: 250 }),
    ]
    expect(findFigureLabels(page).size).toBe(0)
  })

  it('des numéros seuls éparpillés (axe d’un diagramme) : gardés', () => {
    const page = [
      ...BODY(700, 3),
      L('19', 600, { x: 300 }), L('18', 590, { x: 250 }), L('17', 580, { x: 200 }), L('16', 570, { x: 150 }), L('15', 560, { x: 100 }),
    ]
    expect(findFigureLabels(page).size).toBe(0)
  })

  it('page sans texte courant (pas de marge connue) : rien n’est écarté', () => {
    expect(findFigureLabels(labelCluster()).size).toBe(0)
  })

  it('des mots seuls en minuscules (pas de capitales) : gardés', () => {
    const page = [
      ...BODY(700, 3),
      L('front', 600, { x: 300 }), L('hem', 590, { x: 250 }), L('back', 580, { x: 200 }), L('neck', 570, { x: 150 }),
    ]
    expect(findFigureLabels(page).size).toBe(0)
  })
})

describe('stripBoilerplate : les étiquettes de schéma sont écartées et comptées', () => {
  it('seules les six lignes de la grappe partent, le compte est dans la trace', () => {
    const trace = {}
    const kept = stripBoilerplate([cover(), backPage(), figurePage()], { trace })[2].map((l) => l.text)
    expect(trace.figureLabelsDropped).toBe(6)
    expect(kept).not.toContain('HEM EDGE')
    expect(kept).not.toContain('RIGHT SHOULDER')
    expect(kept).not.toContain('UPPER YOKE')
    expect(kept).toContain('LEFT FRONT') // le vrai titre, calé sur la marge
    expect(kept).toContain('Row 1 (WS): P2, *k2, p1* to last 4 sts, k2, p2.')
  })
})

describe('buildReaderFromPages : le texte du schéma ne crée ni étape, ni section, ni remarque', () => {
  const texts = (r) => JSON.stringify(r.sections)
  const build = () => buildReaderFromPages([cover(), backPage(), figurePage(), rightFrontPage()], { fileName: 'Sample_Pullover.pdf' })

  it('aucune section « HEM EDGE », aucune étape « RIGHT FRONT » en fin de la partie précédente', () => {
    const { reader, stats } = build()
    const titles = reader.sections.map((s) => s.title)
    expect(titles).not.toContain('HEM EDGE')
    expect(texts(reader)).not.toContain('HEM EDGE')
    expect(texts(reader)).not.toContain('RIGHT SHOULDER')
    expect(texts(reader)).not.toContain('UPPER YOKE')
    const section4 = reader.sections.find((s) => s.title === 'SECTION 4')
    expect(section4.steps.map((st) => st.t).join('|')).not.toContain('RIGHT FRONT')
    expect(stats.figureLabelsDropped).toBe(6)
  })

  it('revue ciblée : « RIGHT FRONT » est à la fois une étiquette du schéma et un vrai titre, le titre survit', () => {
    const { reader } = build()
    const titles = reader.sections.map((s) => s.title)
    expect(titles.filter((t) => t === 'RIGHT FRONT')).toHaveLength(1)
    expect(titles).toContain('LEFT FRONT')
    const right = reader.sections.find((s) => s.title === 'RIGHT FRONT')
    expect(right.steps.length).toBeGreaterThan(3)
  })
})
