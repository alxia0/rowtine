// @vitest-environment jsdom
// Import PDF : un patron qui range ses diagrammes par taille en fin de document, un titre par taille
// (structure du Salty Days Sweater, texte inventé). Chaque diagramme garde sa section, ses tailles et son
// image ; aucune section de repli ne vient s'y ajouter ; un schéma annoté posé en haut de page, sans texte
// qui le rattache, va en galerie.
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/utils/pdf', () => ({
  extractPages: vi.fn(),
  extractDocMetaTitle: vi.fn().mockResolvedValue(''),
  renderPdfPageToDataUrl: vi.fn().mockResolvedValue('data:image/jpeg;base64,PAGE'),
  extractImagesWithPos: vi.fn().mockResolvedValue([]),
  extractVectorRegions: vi.fn().mockResolvedValue([]),
  readFileAsDataUrl: vi.fn().mockResolvedValue(''),
}))
import { extractPages, extractImagesWithPos } from '@/utils/pdf'
import { parsePdfLocally } from '@/utils/pdf-import'
import { insertChartPages } from '@/utils/pdf-import/chart-headings'
import { patternToMd } from '@/utils/pattern-md/serialize'
import { mdToPattern } from '@/utils/pattern-md/parse'
import { patternFromResult } from '@/utils/import-queue'

const L = (text, y, o = {}) => ({ text, size: 9.5, bold: false, x: 50, y, ...o })
const H1 = (text, y) => L(text, y, { size: 13.5 })
const H2 = (text, y) => L(text, y, { size: 10.5 })
const FOOT = (n) => L(`©Maple Studio page ${n}`, 18, { size: 10, x: 15 })

const PAGES = () => [
  [
    L('Maple Days Sweater', 734, { size: 33, x: 138 }),
    L('SIZES:', 700, { bold: true }),
    L('XS (S, M, L, XL) (2XL, 3XL, 4XL, 5XL)', 686),
    L('This pullover starts at the neck and grows downwards, flat first and then in the round.', 296, { size: 10 }),
  ],
  [
    H1('BACK YOKE', 742),
    L('With a 4 mm circular needle cast on 18 (21, 24, 27, 27) (27, 27, 27, 27) sts. Do not join yet.', 710),
    L('Row 1 (RS): K2, *p1, k2*, rep *-* to last st, k1.', 680),
    L('Row 2 (WS): P2, *k1, p2*, rep *-* to last st, p1.', 665),
    L('Follow Chart A in your size, then Chart B on every round.', 640),
    FOOT(2),
  ],
  [
    H1('CHART A (worked flat)', 761),
    H2('Chart A size XS', 723),
    L('RS rows: Start with the 5 edge sts, repeat the 6 sts of the motif 4 times, then end with the last 3 sts.', 706),
    L('WS rows: Work the sts as they appear.', 691),
    H2('Chart A sizes S, M, L, XL, 3XL & 5XL', 497),
    L('RS rows: Start with the 6 edge sts, repeat the 6 sts of the motif 5 times, then end with the last 4 sts.', 480),
    L('WS rows: Work the sts as they appear.', 465),
    FOOT(3),
  ],
  [
    H1('CHART B (worked in the round)', 531),
    H2('CHART B size XS', 504),
    H2('CHART B size S', 261),
    FOOT(4),
  ],
  [
    H2('CHART B size M, 3XL & 5XL', 750),
    H2('CHART B size L & 4XL', 515),
    H2('CHART C (worked in the round)', 270),
    L('Heads up: on Rnd 9 change the order of the first sts so that the join stays invisible:', 252),
    L('Ssk, yo, then repeat the motif up to two sts before the marker, k2tog and slip the marker.', 237),
    L('Carry on with the next rnd as set.', 222),
    FOOT(5),
  ],
]
// Image posée sous un titre : bord haut un peu sous lui, comme dans le PDF d'origine.
const img = (src, page, y, w, h, o = {}) => ({ src, page, x: 50, y, w, h, hash: src, ...o })
const IMAGES = () => [
  img('data:A-XS', 3, 676, 536, 195),
  img('data:A-SMLXL', 3, 435, 549, 190),
  img('data:B-XS', 4, 491, 397, 264),
  img('data:B-S', 4, 249, 413, 257),
  img('data:B-M', 5, 740, 449, 262),
  img('data:B-L', 5, 507, 490, 270),
  img('data:C', 5, 205, 536, 160),
]
const run = async (pages = PAGES(), images = IMAGES()) => {
  extractPages.mockResolvedValue(pages)
  extractImagesWithPos.mockResolvedValue(images)
  return parsePdfLocally({ name: 'maple.pdf' })
}
const find = (r, title) => r.reader.sections.find((s) => s.title === title)
const stepImgs = (r) => r.reader.sections.flatMap((s) => s.steps.flatMap((st) => st.imgs || []))

beforeEach(() => {
  vi.clearAllMocks()
  extractImagesWithPos.mockResolvedValue([])
})

describe('titres de diagramme par taille, sans texte dessous', () => {
  it('chaque titre garde sa section, avec son image et ses tailles', async () => {
    const r = await run()
    expect(find(r, 'CHART B size XS')).toMatchObject({ kind: 'diagramme', sizes: ['XS'], chart: { img: 'data:B-XS', sizes: ['XS'] } })
    expect(find(r, 'CHART B size S')).toMatchObject({ sizes: ['S'], chart: { img: 'data:B-S' } })
    expect(find(r, 'CHART B size L & 4XL')).toMatchObject({ sizes: ['L', '4XL'], chart: { img: 'data:B-L' } })
  })

  it('une taille qui partage son diagramme garde toute sa portée', async () => {
    const r = await run()
    const sec = find(r, 'CHART B size M, 3XL & 5XL')
    expect(sec.sizes).toEqual(['M', '3XL', '5XL'])
    expect(sec.chart).toMatchObject({ img: 'data:B-M', sizes: ['M', '3XL', '5XL'] })
  })

  it('les images de ces diagrammes ne tombent ni sur les titres en note ni dans une autre partie', async () => {
    const r = await run()
    expect(r.reader.sections.flatMap((s) => s.steps.filter((st) => /CHART B size/.test(st.t || '')))).toEqual([])
    expect(stepImgs(r).filter((s) => /^data:B-/.test(s))).toEqual([])
  })

  it('aucune section de repli « Diagramme » ni diagramme sans image', async () => {
    const r = await run()
    expect(r.reader.sections.filter((s) => /^Diagramme/.test(s.title))).toEqual([])
    expect(r.reader.sections.filter((s) => s.chart && !s.chart.img)).toEqual([])
    expect(r.reader.sections.filter((s) => s.kind === 'diagramme').length).toBe(r.reader.sections.filter((s) => s.kind === 'diagramme' && s.steps.length).length)
  })

  it('tailles et image survivent à l’enregistrement en Rowtine-MD (aller-retour)', async () => {
    const { md } = patternToMd(patternFromResult(await run()))
    const back = mdToPattern(md).pattern.reader.sections.find((s) => s.title === 'CHART B size M, 3XL & 5XL')
    expect(back).toMatchObject({ sizes: ['M', '3XL', '5XL'], chart: { sizes: ['M', '3XL', '5XL'] } })
    expect(back.chart.img).toBeTruthy()
  })

  it('aller-retour Rowtine-MD : les sept diagrammes (A, B, C) gardent image et tailles', async () => {
    const r = await run()
    const sections = (pat) => pat.reader.sections.filter((s) => s.kind === 'diagramme')
    const before = sections(r)
    expect(before.map((s) => !!s.chart?.img)).toEqual(Array(7).fill(true))
    const back = sections(mdToPattern(patternToMd(patternFromResult(r)).md).pattern)
    expect(back.map((s) => [s.title, !!s.chart?.img, s.chart?.sizes || null, s.sizes || null])).toEqual(
      before.map((s) => [s.title, true, s.chart.sizes || null, s.sizes || null]),
    )
  })
})


describe('diagramme dont l’image est séparée du titre par ses consignes de rangs', () => {
  const IMG_A = () => [img('data:A-XS', 3, 676, 536, 195), img('data:A-SMLXL', 3, 435, 549, 190)]
  const chartSteps = (sec) => sec.steps.filter((st) => st.chart)

  it('le dessin sous « RS rows / WS rows » devient le diagramme de sa partie, avec ses tailles', async () => {
    const r = await run()
    const xs = find(r, 'Chart A size XS')
    expect(xs.chart).toMatchObject({ img: 'data:A-XS', sizes: ['XS'], rows: 0, cols: 0 })
    expect(xs.steps[0]).toEqual({ chart: true })
    expect(find(r, 'Chart A sizes S, M, L, XL, 3XL & 5XL').chart).toMatchObject({ img: 'data:A-SMLXL', sizes: ['S', 'M', 'L', 'XL', '3XL', '5XL'] })
  })

  it('les consignes de rangs restent, sans image', async () => {
    const xs = find(await run(), 'Chart A size XS')
    expect(xs.steps.map((st) => st.t || '').join(' ')).toMatch(/RS rows: Start with the 5 edge sts.*WS rows: Work the sts as they appear\./)
    expect(xs.steps.flatMap((st) => st.imgs || [])).toEqual([])
  })

  it('un diagramme sans tailles, sur une page de diagrammes par taille, est suivi lui aussi', async () => {
    const c = find(await run(), 'CHART C (worked in the round)')
    expect(c.chart).toMatchObject({ img: 'data:C', rows: 0, cols: 0 })
    expect(c.chart).not.toHaveProperty('sizes')
    expect(c).not.toHaveProperty('sizes')
    expect(chartSteps(c)).toHaveLength(1)
  })

  it('aucune image de diagramme ne reste en image d’étape, aucune n’est perdue', async () => {
    const r = await run()
    expect(stepImgs(r)).toEqual([])
    const kept = [...r.reader.sections.map((s) => s.chart?.img), ...r.pattern.gallery.map((g) => g.src)].filter(Boolean)
    expect(kept.sort()).toEqual(IMAGES().map((i) => i.src).sort())
  })

  it('un patron sans diagramme par taille garde ses images en images d’étape', async () => {
    const pages = PAGES()
    pages[2] = [H1('CHART A (worked flat)', 761), H2('Chart A', 723), pages[2][2], pages[2][3], FOOT(3)]
    pages[3] = [H1('CHART B (worked in the round)', 531), FOOT(4)]
    pages[4] = [H2('CHART C (worked in the round)', 270), ...pages[4].slice(3)]
    const r = await run(pages, [img('data:A', 3, 676, 536, 195), img('data:C', 5, 205, 536, 160)])
    // (le repli pleine page « Diagramme » existe pour ce cas : il ne compte pas)
    expect(r.reader.sections.filter((s) => s.chart && s.title !== 'Diagramme')).toEqual([])
    expect(stepImgs(r).sort()).toEqual(['data:A', 'data:C'])
  })

  it('deux dessins dans la même partie : aucun n’est pris pour son diagramme', async () => {
    const r = await run(PAGES(), [...IMAGES(), img('data:A-XS-bis', 3, 560, 300, 120)])
    const xs = find(r, 'Chart A size XS')
    expect(xs.chart).toBeUndefined()
    expect(xs.steps.flatMap((st) => st.imgs || []).sort()).toEqual(['data:A-XS', 'data:A-XS-bis'])
  })

  it('un diagramme sans tailles titré sur une AUTRE page garde son image en image d’étape', async () => {
    const pages = [...PAGES(), [H2('CHART D (worked flat)', 700), L('Work each row as written in the chart below.', 680), FOOT(6)]]
    const r = await run(pages, [...IMAGES(), img('data:D', 6, 660, 500, 200)])
    const d = find(r, 'CHART D (worked flat)')
    expect(d.chart).toBeUndefined()
    expect(d.steps.flatMap((st) => st.imgs || [])).toEqual(['data:D'])
  })

  it('une région dessinée ou une vignette n’est pas prise pour le diagramme', async () => {
    const small = await run(PAGES(), [img('data:A-XS', 3, 676, 60, 60)])
    expect(find(small, 'Chart A size XS').chart).toBeUndefined()
    const region = await run(PAGES(), [img('data:A-XS', 3, 676, 536, 195, { kind: 'reference' })])
    expect(find(region, 'Chart A size XS').chart).toBeUndefined()
    expect(region.reader.sections.flatMap((x) => x.steps.flatMap((st) => st.imgs || []))).toEqual(['data:A-XS'])
  })

  it('un dessin rangé sous le titre mais sur la page suivante n’est pas pris pour son diagramme', async () => {
    const pages = [...PAGES(), [FOOT(6)]]
    const r = await run(pages, [...IMAGES().filter((i) => i.src !== 'data:C'), img('data:C', 6, 780, 536, 160)])
    const c = find(r, 'CHART C (worked in the round)')
    expect(c.chart).toBeUndefined()
    expect(stepImgs(r)).toEqual(['data:C'])
  })
})

describe('schéma annoté posé en haut de page, sans texte qui le rattache', () => {
  // Les étiquettes se reconnaissent à l'abscisse de début de ligne : lignes avec leurs morceaux (`parts`).
  const LP = (text, y, o = {}) => ({ ...L(text, y, o), parts: [{ x: o.x ?? 50, text }] })
  const LABELS = [['FRONT RIGHT', 318, 753], ['NECK EDGE', 278, 745], ['SHOULDER R', 313, 741], ['FRONT LEFT', 220, 733], ['SHOULDER L', 232, 724], ['YOKE', 255, 709]]
  const pages = (withLabels = true) => [
    [L('Maple Days Sweater', 734, { size: 33, x: 138 }), L('SIZES:', 700, { bold: true }), L('XS (S, M, L, XL) (2XL, 3XL, 4XL, 5XL)', 686)],
    [
      H1('BACK YOKE', 742),
      L('With a 4 mm circular needle cast on 18 (21, 24, 27, 27) (27, 27, 27, 27) sts. Do not join yet.', 710),
      L('Row 1 (RS): K2, *p1, k2*, rep *-* to last st, k1.', 680),
      L('This part is finished: break the yarn and leave the sts waiting while you knit the fronts.', 300),
      FOOT(2),
    ],
    [
      L('Maple Days Sweater', 802, { size: 20.8, x: 200 }),
      ...(withLabels ? LABELS.map(([t, x, y]) => LP(t, y, { size: 5.5, x })) : []),
      H1('LEFT FRONT', 590),
      LP('Starting at the neck, pick up and knit 26 (28, 30, 32, 34) sts along the left edge with a circular needle.', 560),
      LP('Row 1 (WS): Knit every stitch, then turn and start the next row of the pattern.', 545),
      LP('Row 2 (RS): K1, *k2, p1*, rep *-* to last 3 sts, k3.', 530),
      FOOT(3),
    ],
  ]
  const schema = [img('data:schema', 3, 829, 541, 377, { x: 93 })]

  it('il va en galerie, pas sous la dernière étape de la partie d’avant', async () => {
    const r = await run(pages(), schema)
    expect(stepImgs(r)).toEqual([])
    expect(r.pattern.gallery.map((g) => g.src)).toEqual(['data:schema'])
  })

  it('sans étiquettes sur le dessin, la passe par position le range comme avant', async () => {
    const r = await run(pages(false), schema)
    expect(stepImgs(r)).toEqual(['data:schema'])
    expect(r.pattern.gallery).toEqual([])
  })

  it('un schéma annoté que le texte annonce (« See the figure below ») reste sous cette étape', async () => {
    const p = pages()
    p[2].splice(1, 0, L('The garment is split into parts, see the figure below:', 797))
    const r = await run(p, [img('data:schema', 3, 785, 541, 377, { x: 93 })])
    expect(stepImgs(r)).toEqual(['data:schema'])
    expect(r.pattern.gallery).toEqual([])
  })

  it('des étiquettes ailleurs sur la page, hors de la boîte du dessin, ne l’écartent pas', async () => {
    const r = await run(pages(), [img('data:photo', 3, 300, 400, 200, { x: 93 })])
    expect(stepImgs(r)).toEqual(['data:photo'])
    expect(r.pattern.gallery).toEqual([])
  })

  it('un dessin à côté des étiquettes, à la même hauteur, n’est pas écarté non plus', async () => {
    const r = await run(pages(), [img('data:side', 3, 829, 150, 377, { x: 420 })])
    expect(stepImgs(r)).toEqual(['data:side'])
  })
})

// Verrou ajouté à la clôture (25/12/2026) : la mutation `keepTitle: true` -> `false` dans insertChartPages n'était
// détectée par aucun test, parce que assemble.js remet `keepTitle` pour tout titre à tailles. Le drapeau est ici
// testé à la source : un titre de diagramme SANS tailles ni ligne dessous (« Chart C ») doit rester une section.
describe('insertChartPages : le bloc remis dans les sections garde son titre', () => {
  const titleLine = { text: 'CHART C (worked in the round)', y: 500, size: 13 }
  const before = { title: 'FINISHING', kind: 'finitions', page: 1, titleLine: { y: 300 }, lines: [] }
  const after = { title: 'Next part', kind: 'corps', page: 3, titleLine: { y: 700 }, lines: [] }
  it('insère le bloc à sa place (page puis hauteur), avec keepTitle, même sans aucune ligne', () => {
    const out = insertChartPages([before, after], [{ page: 2, titleLine, lines: [] }])
    expect(out.map((x) => x.title)).toEqual(['FINISHING', 'CHART C (worked in the round)', 'Next part'])
    expect(out[1]).toMatchObject({ kind: 'diagramme', keepTitle: true, page: 2, ref: null, intro: false })
    expect(out[1].lines).toEqual([])
  })
  it('un bloc après la dernière section est ajouté à la fin', () => {
    const out = insertChartPages([before], [{ page: 4, titleLine, lines: [] }])
    expect(out.map((x) => x.title)).toEqual(['FINISHING', 'CHART C (worked in the round)'])
  })
})
