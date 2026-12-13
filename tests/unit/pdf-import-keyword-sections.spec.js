// Un paragraphe « Toe: ... », « Foot: ... » (mot-clé + deux-points, 50 caracteres ou plus,
// precede d'un vrai blanc de paragraphe) ouvre une section de travail cochable.
// Geometrie reelle de Boot Socks : taille 11,04, interligne 12,36, blanc de paragraphe 24,7.
import { describe, it, expect } from 'vitest'
import { segmentSections } from '@/utils/pdf-import/segment'
import { buildReaderFromPages } from '@/utils/pdf-import/assemble'

const SIZE = 11.04
const PITCH = 12.36
const PARA = 24.7

// entries : [texte, ecart avec la ligne precedente]. Un texte de plus de 80 caracteres est
// replie en lignes de 80 caracteres au plus (interligne 12,36), comme dans le PDF : sans
// ces lignes repliees, l'interligne modal serait le blanc de paragraphe et aucun titre
// ne serait detecte (fixture vide).
const wrap = (text) => {
  const out = []
  let rest = text
  while (rest.length > 80) {
    let cut = rest.lastIndexOf(' ', 80)
    if (cut < 50) cut = 80
    out.push(rest.slice(0, cut))
    rest = rest.slice(cut).trimStart()
  }
  out.push(rest)
  return out
}
const page = (entries, size = SIZE) => {
  let y = 780
  const lines = []
  entries.forEach(([text, gap, bold = false], i) => {
    wrap(text).forEach((t, j) => {
      if (i > 0 || j > 0) y -= j === 0 ? gap : PITCH
      lines.push({ text: t, size, bold, y, parts: [{ x: 36, text: t }] })
    })
  })
  return lines
}
const cover = () => [
  { text: 'BOOT SOCKS', size: 24, bold: true, y: 780, parts: [{ x: 36, text: 'BOOT SOCKS' }] },
]

const COLON_TOE =
  'Toe: Work the toe of the sock by increasing at both sides until you reach the full stitch count, then go on.'
// Ordre reel de Boot Socks : Materials, Gauge (bloc echantillon, qui avale tout), puis un
// rang de motif (« Row 1: ») qui referme la soupape, puis la ligne « Instructions » isolee.
const BEFORE = [
  ['A cosy pair of socks worked from the cuff down, with a plain heel and a rounded toe. They are quick to make, they wear well, and they suit any yarn.', PARA],
  ['Materials', PARA],
  ['Yarn: 100 g of fingering weight wool in the colour of your choice, any brand.', PITCH],
  ['Gauge', PARA],
  ['13 stitches and 18 rows = 2 inches in stockinette stitch after blocking.', PITCH],
  ['Row 1: Knit one stitch and purl one stitch across all of the stitches in the round.', PARA],
  ['Instructions', PARA],
  ['Cast on: Hold the needle of one circular in front of the cable of the second circular.', PARA],
]
const toeBlock = (toeGap = PARA) => [
  [COLON_TOE, toeGap],
  ['Row one - Knit one stitch, then slip one stitch and pass it over the knit one.', PITCH],
  ['Row two - Purl one stitch, then repeat to the end of the row and turn the work.', PITCH],
]
const AFTER = [
  ['Foot: Continue in the round without any shaping until the sock fits to the base of the heel.', PARA],
  ['Heel: Divide the stitches onto two needles and work the heel flap back and forth in rows.', PARA],
  ['Leg: Pick up the stitches again and work in the round until the leg is as long as you wish.', PARA],
  ['Cuff: Finish with a stretchy ribbing worked for two inches, then bind off very loosely.', PARA],
]

const pagesOf = (entries) => [cover(), page(entries)]
const titles = (secs) => secs.map((s) => s.title)

describe('Mot: ouvre une section de travail (structure Boot Socks)', () => {
  const entries = [...BEFORE, ...toeBlock(), ...AFTER]

  it('ouvre Toe, Foot, Heel, Leg, Cuff dans cet ordre', () => {
    const t = titles(segmentSections(pagesOf(entries)))
    const idx = ['Toe', 'Foot', 'Heel', 'Leg', 'Cuff'].map((w) => t.indexOf(w))
    expect(idx.every((i) => i >= 0)).toBe(true)
    expect([...idx].sort((a, b) => a - b)).toEqual(idx)
  })

  it('le paragraphe Cast on ne forme pas de section', () => {
    expect(titles(segmentSections(pagesOf(entries)))).not.toContain('Cast on')
  })

  it('la ligne Toe: reste verbatim dans sa section', () => {
    const toe = segmentSections(pagesOf(entries)).find((s) => s.title === 'Toe')
    expect(toe.kind).toBe('pointe')
    expect(toe.lines[0].text).toBe(wrap(COLON_TOE)[0])
  })

  it('chaque section a une etape cochable, les Row one - ne sont pas des notes', () => {
    const { reader } = buildReaderFromPages(pagesOf(entries))
    const toe = reader.sections.find((s) => s.title === 'Toe')
    expect(toe).toBeTruthy()
    const rowOne = toe.steps.find((st) => /Row one/.test(st.t))
    expect(rowOne).toBeTruthy()
    expect(rowOne.note).toBeFalsy()
    for (const w of ['Toe', 'Foot', 'Heel', 'Leg', 'Cuff']) {
      const sec = reader.sections.find((s) => s.title === w)
      expect(sec, w).toBeTruthy()
      expect(sec.steps.some((st) => !st.note), w).toBe(true)
    }
  })

  it('les sections de reference sont les memes qu\'avec les seuls Foot:... (rien disparu)', () => {
    const withToe = segmentSections(pagesOf(entries)).filter((s) => s.ref).map((s) => [s.title, s.ref, s.lines.length])
    const without = segmentSections(pagesOf([...BEFORE, ...AFTER])).filter((s) => s.ref).map((s) => [s.title, s.ref, s.lines.length])
    expect(withToe).toEqual(without)
    expect(withToe.length).toBeGreaterThan(0)
  })
})

describe('Mot: n ouvre pas', () => {
  it('Gauge: n\'ouvre pas de section (hors liste fermee, kind echantillon non travail)', () => {
    const e = [...BEFORE]
    e.splice(5, 0, ['Gauge: 13 stitches and 18 rows = 2 inches in stockinette stitch after blocking. Check it on a swatch before you begin.', PARA])
    const secs = segmentSections(pagesOf(e))
    expect(secs.filter((s) => s.title === 'Gauge')).toHaveLength(1)
  })

  it('Toe: dans un bloc de reference (Materials) : pas de section', () => {
    const e = [...BEFORE]
    e.splice(3, 0, [COLON_TOE, PARA])
    const secs = segmentSections(pagesOf(e))
    expect(titles(secs)).not.toContain('Toe')
  })

  it('Toe: colle a la ligne precedente (ecart 12,36) : pas de section', () => {
    const secs = segmentSections(pagesOf([...BEFORE, ...toeBlock(PITCH)]))
    expect(titles(secs)).not.toContain('Toe')
  })
})

describe('Mot: ne perd jamais un titre de section', () => {
  const TITLED = (title) => [
    ['A cosy pair of socks worked from the cuff down, with a plain heel and a rounded toe. They are quick to make, they wear well, and they suit any yarn.', PARA],
    ['Some more plain words to give the page a steady line pitch for the test here.', PITCH],
    [title, PARA, true],
    ['Cuff: Finish with a stretchy ribbing worked for two inches, then bind off very loosely.', PARA],
    ['Then weave in the ends and block the socks gently so that they keep their shape well.', PITCH],
  ]
  it('titre suivi directement de Cuff: : le titre reste', () => {
    const { reader } = buildReaderFromPages(pagesOf(TITLED('Ribbed Socks for Kids')))
    expect(JSON.stringify(reader.sections)).toMatch(/Ribbed Socks for Kids/)
  })

  it('paragraphe Toe: apres du texte de corps : ouvre sa section', () => {
    const e = [...TITLED('Ribbed Socks for Kids'), ...toeBlock()]
    expect(titles(segmentSections(pagesOf(e)))).toContain('Toe')
  })
})

describe('Mot: le texte d\'introduction ordinaire reste en Presentation', () => {
  const INTRO = [
    ['Yarn: 100 g of fingering weight wool in the colour of your choice, any brand at all.', PARA],
    ['These socks are worked from the cuff down and they are very easy to knit, even for you.', PARA],
    ['DOS: Work the back of the garment in stockinette stitch until it measures twelve inches.', PARA],
    ['Then continue with the pattern as described in the instructions given further below.', PITCH],
  ]
  it('Yarn: et DOS: n\'ouvrent aucune section', () => {
    const secs = segmentSections(pagesOf(INTRO))
    expect(titles(secs)).not.toContain('Yarn')
    expect(titles(secs)).not.toContain('DOS')
    expect(secs).toHaveLength(1)
    expect(secs[0].lines.some((l) => /easy to knit/.test(l.text))).toBe(true)
  })
})

