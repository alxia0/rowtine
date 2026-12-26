// @vitest-environment jsdom
// Import PDF : diagrammes réservés à certaines tailles, repérés par leur titre (chart-headings.js).
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/utils/pdf', () => ({
  extractPages: vi.fn(),
  extractDocMetaTitle: vi.fn().mockResolvedValue(''),
  renderPdfPageToDataUrl: vi.fn().mockResolvedValue('data:image/jpeg;base64,COVER'),
  extractImagesWithPos: vi.fn().mockResolvedValue([]),
  extractVectorRegions: vi.fn().mockResolvedValue([]),
  readFileAsDataUrl: vi.fn().mockResolvedValue(''),
}))
import { extractPages, extractImagesWithPos, extractVectorRegions } from '@/utils/pdf'
import { parsePdfLocally } from '@/utils/pdf-import'
import { buildReaderFromPages } from '@/utils/pdf-import/assemble'
import { joinSplitChartTitles, matchHeadings, namesChart } from '@/utils/pdf-import/chart-headings'
import { hasRtlAxis } from '@/utils/pdf-import/symbol-font'
import { cutAboveHeadings } from '@/utils/pdf-import/vector-regions'
import { resolveChartScope } from '@/utils/pdf-import/size-scope'
import { patternToMd } from '@/utils/pattern-md/serialize'
import { mdToPattern } from '@/utils/pattern-md/parse'
import { patternFromResult } from '@/utils/import-queue'

const L = (text, y, o = {}) => ({ text, size: 9, bold: false, x: 40, y, ...o })
const LABELS = ['1', '2', '3', '4', '5', '6', '7']
// Légendes différentes : une ligne répétée d'une page à l'autre partirait avec les pieds de page.
const legend = (what) => [L(`= purl on the right side of the ${what}`, 90), L(`= knit on the right side of the ${what}`, 78), L(`= stitches cast on for the ${what}`, 66)]

// Page 1 : le patron ; page 2 : deux diagrammes de torsade ; pages 3 et 4 : dos et devant, taille 3.
const PAGES = () => [
  [
    L('Harbour Pullover', 780, { size: 24 }),
    L('Sizes: 1 (2) 3 (4) 5 (6) 7', 740),
    L('Back panel', 700, { size: 14, bold: true }),
    L('Row 1: Cast on 40 (44) 48 (52) 56 (60) 64 sts and knit to the end of the row.', 680),
    L('Row 2: Purl all stitches to the end of the row, then turn the work.', 660),
  ],
  [
    L('LEAF CHART FOR SIZES 2, 3', 574),
    L('AND 4', 563),
    L('= knit on the right side, purl on the wrong side', 531, { size: 8 }),
    L('LEAF CHART FOR SIZES 5, 6', 291),
    L('AND 7', 281),
    L('= knit on the right side, purl on the wrong side', 253, { size: 8 }),
  ],
  [L('Size 3 – back panel', 571, { size: 26, x: 296 }), L('KEY TO THE CHART', 139, { size: 12 }), ...legend('back')],
  [L('Size 3 – front panel', 571, { size: 26, x: 296 }), L('KEY TO THE CHART', 139, { size: 12 }), ...legend('front')],
]
const region = (page, y, h, src, o = {}) => ({ src, page, x: 20, y, w: 700, h, kind: 'reference', ...o })
const REGIONS = () => [
  region(2, 598, 380, 'data:c24'), region(2, 310, 390, 'data:c57'),
  region(3, 558, 700, 'data:back3', { kind: 'grid' }), region(4, 558, 700, 'data:front3', { kind: 'grid' }),
]
const run = async (pages = PAGES(), regions = REGIONS(), stats = { rtlPages: [2, 3, 4] }) => {
  extractPages.mockImplementation(async (_f, _cb, { textStats }) => { Object.assign(textStats, stats); return pages })
  extractVectorRegions.mockResolvedValue(regions)
  return parsePdfLocally({ name: 'harbour.pdf' })
}
const find = (r, title) => r.reader.sections.find((s) => s.title === title)
const allImgs = (r) => r.reader.sections.flatMap((s) => s.steps.flatMap((st) => st.imgs || []))

beforeEach(() => {
  vi.clearAllMocks()
  extractImagesWithPos.mockResolvedValue([])
})

describe('titre et tailles, sans image', () => {
  it('la fixture donne bien un patron en sept tailles', () => {
    expect(buildReaderFromPages(PAGES()).reader.sizeLabels).toEqual(LABELS)
  })

  it('un titre coupé sur deux lignes donne une section et toutes ses tailles', () => {
    const r = buildReaderFromPages(PAGES())
    expect(find(r, 'LEAF CHART FOR SIZES 2, 3 AND 4')).toMatchObject({ kind: 'diagramme', sizes: ['2', '3', '4'] })
    expect(find(r, 'LEAF CHART FOR SIZES 5, 6 AND 7')).toMatchObject({ kind: 'diagramme', sizes: ['5', '6', '7'] })
    expect(r.reader.sections.some((s) => /^AND/.test(s.title))).toBe(false)
  })

  it('une police de symboles sur la page ne réunit pas deux diagrammes de tailles différentes', () => {
    const r = buildReaderFromPages(PAGES(), { symbolZones: [{ page: 2, x0: 30, y0: 40, x1: 400, y1: 590 }] })
    expect(find(r, 'LEAF CHART FOR SIZES 2, 3 AND 4').sizes).toEqual(['2', '3', '4'])
    expect(find(r, 'LEAF CHART FOR SIZES 5, 6 AND 7').sizes).toEqual(['5', '6', '7'])
  })

  it('« Size 3 – back panel » : une section de diagramme, sa légende dedans, rien ailleurs', () => {
    const r = buildReaderFromPages(PAGES())
    for (const title of ['Size 3 – back panel', 'Size 3 – front panel']) {
      const sec = find(r, title)
      expect(sec).toMatchObject({ kind: 'diagramme', sizes: ['3'] })
      expect(sec.steps.map((s) => s.t).join(' ')).toContain('purl on the right side')
    }
    const elsewhere = r.reader.sections.filter((s) => s.kind !== 'diagramme')
    expect(JSON.stringify([elsewhere, r.reader.reference])).not.toContain('Size 3 –')
  })

  it('une partie à tricoter titrée « Size 3 – back panel » garde ses rangs', () => {
    const pages = PAGES()
    pages[2] = [pages[2][0], L('Row 1: Knit all stitches to the end.', 500), L('Row 2: Purl all stitches to the end.', 480), ...legend('back')]
    const r = buildReaderFromPages(pages)
    const rows = r.reader.sections.filter((s) => s.kind !== 'diagramme').flatMap((s) => s.steps.map((st) => st.t))
    expect(rows).toEqual(expect.arrayContaining([expect.stringContaining('Knit all stitches to the end')]))
  })

  // Ce qui suit la légende sur la même page concerne souvent toutes les tailles.
  const FINISHING = [
    L('FINISHING', 50, { size: 14, bold: true }),
    L('Sew the shoulder seams and weave in all ends.', 38),
    L('Pick up 80 (84) 88 (92) 96 (100) 104 sts around the neck.', 26),
  ]
  it('une vraie section après la légende reste une section, pour toutes les tailles', () => {
    const pages = PAGES()
    pages[2] = [...pages[2], ...FINISHING]
    const r = buildReaderFromPages(pages)
    const sec = find(r, 'FINISHING')
    expect(sec).toMatchObject({ kind: 'finitions' })
    expect(sec).not.toHaveProperty('sizes')
    expect(sec.steps).toHaveLength(2)
    const order = r.reader.sections.map((s) => s.title)
    expect(order.indexOf('Size 3 – back panel')).toBeLessThan(order.indexOf('FINISHING'))
    const chart = find(r, 'Size 3 – back panel')
    expect(chart.sizes).toEqual(['3'])
    expect(chart.steps.map((s) => s.t).join(' ')).toMatch(/KEY TO THE CHART.*purl on the right side/)
    expect(chart.steps.map((s) => s.t).join(' ')).not.toMatch(/FINISHING|shoulder seams/)
  })

  it('un titre de section seul en bas de page n’entre pas dans le diagramme', () => {
    const pages = PAGES().slice(0, 3)
    pages[2] = [...pages[2], FINISHING[0]]
    pages.push(FINISHING.slice(1))
    expect(find(buildReaderFromPages(pages), 'FINISHING')?.steps).toHaveLength(2)
  })

  it('un autre diagramme titré sur la page n’entre pas dans le premier', () => {
    const pages = PAGES()
    pages[2] = [...pages[2], L('CHART B', 50, { size: 12, bold: true }), L('= twisted stitch worked by everyone', 38)]
    const r = buildReaderFromPages(pages)
    expect(find(r, 'CHART B')).toBeTruthy()
    expect(find(r, 'CHART B')).not.toHaveProperty('sizes')
    expect(JSON.stringify(find(r, 'Size 3 – back panel').steps)).not.toContain('twisted stitch')
  })

  it('« CHART FOR SLEEVE » et sa légende n’entrent pas dans le diagramme de la taille 3', () => {
    const pages = PAGES()
    pages[2] = [...pages[2], L('CHART FOR SLEEVE', 50, { size: 12, bold: true }), L('= twisted stitch on the sleeve', 38)]
    const r = buildReaderFromPages(pages)
    expect(find(r, 'CHART FOR SLEEVE')).toBeTruthy()
    expect(find(r, 'CHART FOR SLEEVE')).not.toHaveProperty('sizes')
    expect(JSON.stringify(find(r, 'Size 3 – back panel').steps)).not.toMatch(/SLEEVE|twisted/)
  })

  it('des chiffres pour toutes les tailles sans titre : aucune section réservée à une taille ne les prend', () => {
    const pages = PAGES()
    pages[2] = [...pages[2], ...FINISHING.slice(1)]
    const secs = buildReaderFromPages(pages).reader.sections.filter((s) => JSON.stringify(s.steps).includes('around the neck'))
    expect(secs).toHaveLength(1)
    expect(secs[0]).not.toHaveProperty('sizes')
  })

  it('la même légende répétée sous chaque diagramme (retirée comme un pied de page) compte quand même', () => {
    const page = (n, side) => [L(`Size ${n} – ${side} panel`, 571, { size: 26, x: 296 }), ...legend('chart')]
    const pages = [PAGES()[0], ...['1', '2', '3', '4'].flatMap((n) => [page(n, 'back'), page(n, 'front')])]
    const charts = buildReaderFromPages(pages).reader.sections.filter((s) => s.kind === 'diagramme')
    expect(charts.map((s) => [s.title, s.sizes])).toEqual(
      ['1', '2', '3', '4'].flatMap((n) => [[`Size ${n} – back panel`, [n]], [`Size ${n} – front panel`, [n]]]))
  })

  it('un titre par tailles sans aucune ligne dessous reste, lisible ou non', () => {
    const pages = PAGES()
    pages[1] = [L('LEAF CHART FOR SIZES 2, 3 AND 4', 574), L('LEAF CHART FOR SIZES 5, 6 AND 9', 291)]
    const r = buildReaderFromPages(pages)
    expect(find(r, 'LEAF CHART FOR SIZES 2, 3 AND 4')?.sizes).toEqual(['2', '3', '4'])
    expect(find(r, 'LEAF CHART FOR SIZES 5, 6 AND 9')).toBeTruthy()
  })

  it('sans légende ni police de symboles, la page n’est pas tenue pour un diagramme', () => {
    const pages = PAGES()
    pages[2] = [pages[2][0], L('This panel is worked flat, from the shoulders to the armholes.', 500)]
    expect(find(buildReaderFromPages(pages), 'Size 3 – back panel')?.kind).not.toBe('diagramme')
  })
})

describe('joinSplitChartTitles', () => {
  const texts = (...lines) => joinSplitChartTitles([lines])[0].map((l) => l.text)
  it.each([
    ['LEAF CHART FOR SIZES 2, 3', 'AND 4', 'LEAF CHART FOR SIZES 2, 3 AND 4'],
    ['Diagramme pour les tailles S, M,', 'L', 'Diagramme pour les tailles S, M, L'],
    ['Diagramm für Größen', 'XL und 2XL', 'Diagramm für Größen XL und 2XL'],
    ['CHART FOR SIZES 2, 3', 'OR 4', 'CHART FOR SIZES 2, 3 OR 4'],
  ])('%s / %s', (a, b, joined) => expect(texts(L(a, 100), L(b, 89))).toEqual([joined]))

  it('titre centré : la seconde ligne est en retrait, sous le milieu de la première', () => {
    expect(texts(L('LEAF CHART FOR SIZES 2, 3', 100, { x: 240 }), L('AND 4', 89, { x: 285 }))).toEqual(['LEAF CHART FOR SIZES 2, 3 AND 4'])
  })

  it('titre sur trois lignes : aucune taille perdue', () => {
    expect(texts(L('CHART FOR SIZES 2, 3,', 100), L('4, 5', 89), L('AND 6', 78))).toEqual(['CHART FOR SIZES 2, 3, 4, 5 AND 6'])
  })

  // Suite reconnue mais impossible à recoller : la dernière taille manquerait. Le texte reste tel
  // quel, la ligne est marquée, et le diagramme n'est réservé à personne.
  it.each([
    ['fin de ligne en plus', L('AND 4 (BACK)', 89)],
    ['trop bas', L('AND 4', 60)],
    ['autre colonne', L('AND 4', 89, { x: 300 })],
    ['autre corps', L('ou 4', 89, { size: 5 })],
  ])('suite non recollée (%s) : liste marquée incomplète', (_n, b) => {
    const [lines] = joinSplitChartTitles([[L('CHART FOR SIZES 2, 3', 100), b]])
    expect(lines.map((l) => [l.text, l.openSizes])).toEqual([['CHART FOR SIZES 2, 3', true], [b.text, undefined]])
  })
  it.each([['4', 'numéro d’axe'], ['- 4 sts', 'puce'], ['and then 4 sts', 'phrase'], ['= knit', 'légende']])('pas une suite : %s (%s)', (text) => {
    expect(joinSplitChartTitles([[L('CHART FOR SIZES 2, 3', 100), L(text, 89)]])[0][0]).not.toHaveProperty('openSizes')
  })

  it.each([
    ['numéro d’axe', L('CHART FOR SIZES 2, 3', 100), L('4', 89)],
    ['autre corps', L('CHART FOR SIZES 2, 3', 100), L('AND 4', 89, { size: 5 })],
    ['trop bas', L('CHART FOR SIZES 2, 3', 100), L('AND 4', 60)],
    ['autre colonne', L('CHART FOR SIZES 2, 3', 100), L('AND 4', 89, { x: 300 })],
    ['pas un diagramme', L('Sizes 2, 3', 100), L('AND 4', 89)],
    ['texte', L('CHART FOR SIZES 2, 3', 100), L('and 4 stitches', 89)],
  ])('ne recolle pas : %s', (_n, a, b) => expect(texts(a, b)).toEqual([a.text, b.text]))
})

describe('resolveChartScope', () => {
  const S = ['XS', 'S', 'M', 'L', 'XL']
  it.each([
    ['Leaf chart for sizes 2, 3 and 4', LABELS, ['2', '3', '4']],
    ['Size 3 – back panel', LABELS, ['3']],
    ['Size 3 - front', LABELS, ['3']],
    ['Taille M : dos', S, ['M']],
    ['Size L chart', S, ['L']],
    ['Sizes S – L', S, ['S', 'M', 'L']],
  ])('%s', (title, labels, sizes) => expect(resolveChartScope(title, labels)).toMatchObject({ status: 'scoped', sizes }))

  it.each([
    ['Chart for needle size 4', LABELS, 'none'],
    ['Size chart', S, 'none'],
    ['Leaf chart for sizes 2, 3 and 9', LABELS, 'unresolved'],
    ['Size 3 – 9 years', LABELS, 'unresolved'],
  ])('%s : aucune portée', (title, labels, status) => expect(resolveChartScope(title, labels)).toEqual({ status }))

  it('des tailles illisibles laissent le diagramme visible pour toutes, avec un avertissement', () => {
    const pages = PAGES()
    pages[1] = [L('LEAF CHART FOR SIZES 2, 3 AND 9', 574), L('= knit on the right side', 531)]
    const r = buildReaderFromPages(pages)
    expect(find(r, 'LEAF CHART FOR SIZES 2, 3 AND 9')).not.toHaveProperty('sizes')
    expect(r.warnings.map((w) => w.code)).toContain('import.scopeUnresolved')
  })
})

describe('image de chaque diagramme', () => {
  it('chaque image va à son titre, avec ses tailles et son sens de lecture', async () => {
    const r = await run()
    const chart = (title) => find(r, title).chart
    expect(chart('LEAF CHART FOR SIZES 2, 3 AND 4')).toMatchObject({ img: 'data:c24', sizes: ['2', '3', '4'], readDir: 'rtl' })
    expect(chart('LEAF CHART FOR SIZES 5, 6 AND 7')).toMatchObject({ img: 'data:c57', sizes: ['5', '6', '7'] })
    expect(chart('Size 3 – back panel')).toMatchObject({ img: 'data:back3', sizes: ['3'], readDir: 'rtl' })
    expect(chart('Size 3 – front panel')).toMatchObject({ img: 'data:front3', sizes: ['3'] })
    expect(find(r, 'Size 3 – back panel').steps[0]).toMatchObject({ chart: true })
    expect(r.reader.sections.some((s) => /^Diagramme/.test(s.title))).toBe(false)
    expect(allImgs(r)).toEqual([])
    expect(r.pattern.gallery).toEqual([])
  })

  it('sans axe numéroté de droite à gauche, aucun sens de lecture inventé', async () => {
    expect(find(await run(PAGES(), REGIONS(), {}), 'Size 3 – back panel').chart.readDir).toBe('')
  })

  it('tailles et sens de lecture survivent à l’enregistrement en Rowtine-MD', async () => {
    const { md } = patternToMd(patternFromResult(await run()))
    expect(md).toContain('0 m × 0 rangs · lecture droite à gauche {rtl} · tailles 2, 3, 4')
    const back = mdToPattern(md).pattern.reader.sections.find((s) => s.title === 'Size 3 – back panel')
    expect(back).toMatchObject({ sizes: ['3'], chart: { sizes: ['3'], readDir: 'rtl' } })
  })

  it('les titres partent vers l’extraction, en numéros de page réels', async () => {
    await run()
    expect(extractVectorRegions.mock.calls[0][2].headings.map((h) => [h.page, h.y])).toEqual([[2, 574], [2, 291], [3, 571], [4, 571]])
  })

  it('un dessin qui porte deux groupes de tailles reste visible pour toutes, avec un avertissement', async () => {
    const r = await run(PAGES(), [region(2, 598, 780, 'data:both')])
    const sec = r.reader.sections.find((s) => s.chart?.img === 'data:both')
    expect(sec).toBeTruthy()
    expect(sec).not.toHaveProperty('sizes')
    expect(sec.chart).not.toHaveProperty('sizes')
    expect(r.warnings.find((w) => w.code === 'import.chartSeveralSizes').params).toEqual({
      page: 2, titles: 'LEAF CHART FOR SIZES 2, 3 AND 4 · LEAF CHART FOR SIZES 5, 6 AND 7',
    })
  })

  it('une grille sans légende sous « Size 3 – back panel » prend ce titre et cette taille', async () => {
    const pages = PAGES()
    pages[2] = [pages[2][0]]
    const sec = (await run(pages)).reader.sections.find((s) => s.chart?.img === 'data:back3')
    expect(sec).toMatchObject({ title: 'Size 3 – back panel', sizes: ['3'], chart: { sizes: ['3'], readDir: 'rtl' } })
  })

  it('une grille trop loin de son titre reste visible pour toutes, avec un avertissement', async () => {
    const pages = PAGES().slice(0, 2)
    pages[1] = [L('LEAF CHART FOR SIZES 2, 3 AND 4', 766), L('Main colour, knit', 725), L('Contrast colour, purl', 689)]
    const r = await run(pages, [region(2, 621, 690, 'data:far', { kind: 'grid' })])
    const sec = r.reader.sections.find((s) => s.chart?.img === 'data:far')
    expect(sec).toBeTruthy()
    expect(sec).not.toHaveProperty('sizes')
    expect(r.warnings.filter((w) => w.code === 'import.chartNoImage').map((w) => w.params)).toEqual([
      { page: 2, titles: 'LEAF CHART FOR SIZES 2, 3 AND 4' },
    ])
  })

  it('aucun avertissement d’image manquante quand chaque diagramme a la sienne, ou un dessin commun déjà signalé', async () => {
    const codes = async (...a) => (await run(...a)).warnings.map((w) => w.code)
    expect(await codes()).not.toContain('import.chartNoImage')
    expect(await codes(PAGES().slice(0, 2), [region(2, 598, 780, 'data:both')])).not.toContain('import.chartNoImage')
  })

  it('une image d’une autre page n’entre pas dans un diagramme réservé : elle va en galerie', async () => {
    const pages = [...PAGES().slice(0, 2), []]
    const r = await run(pages, [...REGIONS().slice(0, 2), region(3, 300, 90, 'data:table')])
    expect(allImgs(r)).not.toContain('data:table')
    expect(r.pattern.gallery.map((g) => g.src)).toEqual(['data:table'])
  })
})

describe('titre dont la liste de tailles est incomplète', () => {
  const page = (b) => [PAGES()[0], [L('LEAF CHART FOR SIZES 2, 3', 574, { x: 240 }), b, L('= knit on the right side', 200)]]
  const image = [region(2, 555, 300, 'data:cable', { kind: 'grid', x: 240, w: 300 })]
  const chartOf = (r) => r.reader.sections.find((s) => s.chart?.img === 'data:cable')

  it('centré : la troisième taille voit son diagramme', async () => {
    const r = await run(page(L('AND 4', 563, { x: 285 })), image)
    expect(chartOf(r)).toMatchObject({ title: 'LEAF CHART FOR SIZES 2, 3 AND 4', sizes: ['2', '3', '4'] })
  })

  it.each([['OR 4'], ['AND 4 (BACK)']])('« %s » : visible pour toutes, avec un avertissement', async (rest) => {
    const r = await run(page(L(rest, 563, { x: 240 })), image)
    expect(chartOf(r)).toBeTruthy()
    expect(r.reader.sections.filter((s) => s.sizes)).toEqual([])
    expect(chartOf(r).chart).not.toHaveProperty('sizes')
    expect(r.warnings.map((w) => w.code)).toContain('import.scopeUnresolved')
  })
})

describe('deux diagrammes côte à côte sur la page', () => {
  const side = (x, src) => region(2, 590, 300, src, { kind: 'grid', x, w: 300 })
  const page = (right) => [PAGES()[0], [L('CHART FOR SIZES 1, 2', 600), L(right, 600, { x: 320 }), L('= knit on the right side', 200)]]

  it('chaque taille a le sien', async () => {
    const r = await run(page('CHART FOR SIZES 3, 4'), [side(40, 'data:left'), side(320, 'data:right')])
    expect(find(r, 'CHART FOR SIZES 1, 2').chart.img).toBe('data:left')
    expect(find(r, 'CHART FOR SIZES 3, 4').chart.img).toBe('data:right')
    expect(r.warnings.map((w) => w.code).filter((c) => /chart/.test(c))).toEqual([])
  })

  it('un diagramme sans tailles à droite reste visible pour toutes', async () => {
    const r = await run(page('CHART B'), [side(40, 'data:left'), side(320, 'data:right')])
    const sec = r.reader.sections.find((s) => s.chart?.img === 'data:right')
    expect(sec).toBeTruthy()
    expect(sec).not.toHaveProperty('sizes')
    expect(sec.chart).not.toHaveProperty('sizes')
  })
})

describe('un dessin qui porte aussi un autre diagramme', () => {
  const both = () => [region(2, 620, 700, 'data:both')]
  const page = (other) => [PAGES()[0], [L('CHART FOR SIZES 1, 2', 600), L('= knit on the right side', 560), L(other, 400), L('= purl on the wrong side', 380)]]

  it.each([['CHART B'], ['CHART FOR SIZES 3 OR 4'], ['Cable chart'], ['Sizes 3 and larger – front panel'], ['Chart for all sizes']])('avec « %s » : visible pour toutes, avec un avertissement', async (other) => {
    const r = await run(page(other), both())
    const sec = r.reader.sections.find((s) => s.chart?.img === 'data:both')
    expect(sec).toBeTruthy()
    expect(sec).not.toHaveProperty('sizes')
    expect(sec.chart).not.toHaveProperty('sizes')
    expect(r.warnings.find((w) => w.code === 'import.chartSeveralSizes')?.params).toEqual({ page: 2, titles: `CHART FOR SIZES 1, 2 · ${other}` })
  })

  // Titres sans tailles, dans les quatre langues, avec ou sans article.
  const OTHERS = [
    'CHART B', 'CHART FOR SLEEVE', 'CHART FOR THE SLEEVES', 'CHART B SLEEVE', 'Chart for cables',
    'Diagramme de la manche', 'Diagramme manches', 'Diagramme Manche (travaillé en rond)', 'DIAGRAMME B AVEC FLOCONS',
    'Diagramm Ärmel', 'Diagramm für den Ärmel', 'Gráfico de la espalda', 'Gráfico mangas',
  ]
  it.each(OTHERS)('« %s » : titre envoyé à la coupe ; dessin resté commun visible pour toutes, avec un avertissement', async (other) => {
    const r = await run(page(other), both())
    expect(extractVectorRegions.mock.calls[0][2].headings.map((h) => [h.title, h.y, h.sizes])).toEqual([
      ['CHART FOR SIZES 1, 2', 600, ['1', '2']], [other, 400, null],
    ])
    const sec = r.reader.sections.find((s) => s.chart?.img === 'data:both')
    expect(sec).toBeTruthy()
    expect(sec).not.toHaveProperty('sizes')
    expect(sec.chart).not.toHaveProperty('sizes')
    expect(r.warnings.find((w) => w.code === 'import.chartSeveralSizes')?.params.titles).toBe(`CHART FOR SIZES 1, 2 · ${other}`)
  })

  it.each([
    'How to read the chart', 'Chart legend', 'KEY TO CHART', 'Key to the chart', 'Voir diagramme', 'Légende du diagramme',
    'Lire le diagramme', 'Zeichenerklärung Diagramm', 'Cómo leer el gráfico', 'Leyenda del gráfico', 'The chart shows right side rows.',
    'Work the chart from right to left', 'Tricoter selon le diagramme B', 'Charts',
  ])('« %s » n’est pas un autre diagramme : le dessin garde ses tailles', async (line) => {
    const r = await run(page(line), both())
    expect(extractVectorRegions.mock.calls[0][2].headings.map((h) => h.title)).toEqual(['CHART FOR SIZES 1, 2'])
    expect(find(r, 'CHART FOR SIZES 1, 2')).toMatchObject({ sizes: ['1', '2'], chart: { img: 'data:both' } })
    expect(r.warnings.map((w) => w.code)).not.toContain('import.chartSeveralSizes')
  })

  it('une fois le dessin coupé, chacun le sien : l’autre diagramme reste visible pour toutes', async () => {
    const r = await run(page('CHART B'), [region(2, 620, 270, 'data:c12'), region(2, 410, 400, 'data:b', { kind: 'grid' })])
    expect(find(r, 'CHART FOR SIZES 1, 2')).toMatchObject({ sizes: ['1', '2'], chart: { img: 'data:c12' } })
    expect(r.reader.sections.find((s) => s.chart?.img === 'data:b')).not.toHaveProperty('sizes')
    expect(r.warnings.map((w) => w.code)).not.toContain('import.chartSeveralSizes')
  })

  it('un titre par tailles sans image, hors du dessin commun, reste signalé', async () => {
    const pages = page('CHART B')
    pages[1].push(L('CHART FOR SIZES 5, 6', 60))
    const r = await run(pages, both())
    expect(r.warnings.filter((w) => w.code === 'import.chartNoImage').map((w) => w.params.titles)).toEqual(['CHART FOR SIZES 5, 6'])
  })

  it('une page sans aucun diagramme par taille n’envoie aucun titre', async () => {
    await run([PAGES()[0], [L('CHART B', 600), L('= knit on the right side', 560)]], both())
    expect(extractVectorRegions.mock.calls[0][2]).not.toHaveProperty('headings')
  })
})

describe('namesChart', () => {
  it.each(['CHART B', 'Cable chart', 'Diagramme 2 : dos', 'Chart A3 (back)', 'Grille B', 'CROCHET CHART', 'Knit chart B', 'Chart A with key', 'Diagramme A et légende', 'Chart for all sizes'])('nomme un diagramme : %s', (t) => expect(namesChart(t)).toBe(true))
  it.each(['KEY TO THE CHART', 'Follow chart B', 'Légende du diagramme', 'See chart A.', 'chart B', 'Charts', 'DIAGRAMMES', 'How to read chart A', 'Read the chart', 'Reading the chart', 'Key and chart symbols', 'Right side'])('ne nomme pas : %s', (t) => expect(namesChart(t)).toBe(false))
})

describe('matchHeadings', () => {
  const H = (y, sizes, o = {}) => ({ page: 2, x: 40, y, size: 10, title: `T${sizes}`, sizes, ...o })
  const grid = (y, h, src) => ({ src, page: 2, x: 30, y, w: 400, h, kind: 'grid' })

  it('titres placés SOUS les diagrammes : aucune attribution au titre du voisin', () => {
    const { matches } = matchHeadings([grid(700, 200, 'A'), grid(520, 200, 'B')], [H(535, ['1']), H(355, ['2'])])
    expect(matches).toEqual([])
  })

  it('un titre trop loin au-dessus n’est pas celui de la grille', () => {
    expect(matchHeadings([grid(500, 200, 'A')], [H(600, ['1'])]).matches).toEqual([])
    expect(matchHeadings([grid(585, 200, 'A')], [H(600, ['1'])]).matches).toHaveLength(1)
  })

  it('une image simple collée sous son titre est retenue, pas celle que le titre traverse', () => {
    const plain = (y, h) => ({ ...grid(y, h, 'A'), kind: undefined })
    expect(matchHeadings([plain(588, 260)], [H(600, ['1'])]).matches).toHaveLength(1)
    expect(matchHeadings([plain(700, 900)], [H(600, ['1'])]).matches).toEqual([])
    expect(matchHeadings([plain(588, 40)], [H(600, ['1'])]).matches).toEqual([])
  })

  it('une même image posée sous deux titres (rognée par la page) n’est réservée à aucune taille', () => {
    const images = [grid(585, 200, 'A'), { ...grid(585, 200, 'A'), page: 3 }]
    expect(matchHeadings(images, [H(600, ['1']), H(600, ['2'], { page: 3 })])).toEqual({ matches: [], ambiguous: [] })
    // Deux grilles dessinées identiques (dos et devant) : chacune garde son titre.
    const drawn = images.map((im) => ({ ...im, pageW: 800 }))
    expect(matchHeadings(drawn, [H(600, ['1']), H(600, ['2'], { page: 3 })]).matches).toHaveLength(2)
  })

  // Une région qui encadre une image de grille (`framedBy`) déborde de l'image : elle peut prendre
  // au passage le titre du diagramme voisin, et le sien serait alors caché à sa taille.
  describe('région qui encadre une image', () => {
    const image = { ...grid(585, 200, 'image'), src: 'image' }
    const framed = (over) => ({ ...grid(585, 200, 'region'), pageW: 800, framedBy: image, anchorY: 585, ...over })
    const S = H(600, ['S'], { title: 'Grille taille S' })
    const M = (o) => H(400, ['M'], { title: 'Grille taille M', ...o })
    const titles = (out) => out.ambiguous.map((a) => [...a.titles].sort())

    it('déborde vers le bas sur le titre suivant : visible pour toutes les tailles, et signalé', () => {
      const out = matchHeadings([framed({ h: 360 })], [S, M()])
      expect(out.matches).toEqual([])
      expect(titles(out)).toEqual([['Grille taille M', 'Grille taille S']])
    })
    it('déborde à droite sur un titre un peu plus bas : même chose', () => {
      const out = matchHeadings([framed({ w: 800 })], [S, M({ x: 400, y: 570 })])
      expect(out.matches).toEqual([])
      expect(titles(out)).toEqual([['Grille taille M', 'Grille taille S']])
    })
    it('les deux boîtes désignent le même titre : rangée sous lui', () => {
      const out = matchHeadings([framed({ h: 240 })], [S, M({ y: 100 })])
      expect(out.matches.map((m) => m.heading.title)).toEqual(['Grille taille S'])
      expect(out.ambiguous).toEqual([])
    })
  })

  describe('diagrammes côte à côte', () => {
    const at = (x, w, src) => ({ ...grid(590, 300, src), x, w })
    const pairs = (images, heads) => matchHeadings(images, heads).matches.map((m) => [m.image.src, m.heading.sizes.join()])
    const [left, right] = [at(40, 300, 'left'), at(320, 300, 'right')]
    const T1 = H(600, ['1', '2'], { title: 'CHART FOR SIZES 1, 2' })
    const T2 = H(600, ['3', '4'], { x: 320, title: 'CHART FOR SIZES 3, 4' })

    it('chaque image prend le titre au-dessus d’elle, quel que soit l’ordre de lecture', () => {
      for (const heads of [[T1, T2], [T2, T1]]) expect(pairs([left, right], heads)).toEqual([['left', '1,2'], ['right', '3,4']])
    })

    it('titres centrés sur leur image', () => {
      expect(pairs([left, right], [{ ...T1, x: 95 }, { ...T2, x: 375 }])).toEqual([['left', '1,2'], ['right', '3,4']])
    })

    it('un long titre de gauche qui déborde sur la colonne de droite ne lui prend pas son image', () => {
      const long = { ...T1, title: 'LEAF CHART FOR THE BACK PANEL, FOR SIZES 1, 2 AND ALSO 5' }
      expect(pairs([left, right], [long, T2])).toEqual([['left', '1,2'], ['right', '3,4']])
    })

    it('l’image d’un diagramme sans tailles, à droite, n’est réservée à personne', () => {
      expect(pairs([left, right], [T1, { ...T2, sizes: null, title: 'CHART B' }])).toEqual([['left', '1,2']])
    })

    it('une image à côté du titre, sans titre à elle, n’est pas réservée', () => {
      expect(pairs([left, right], [T1])).toEqual([['left', '1,2']])
    })

    it('une seule image sous deux titres côte à côte : à personne, signalée', () => {
      const { matches, ambiguous } = matchHeadings([at(40, 700, 'both')], [T1, T2])
      expect(matches).toEqual([])
      expect(ambiguous.map((a) => a.titles)).toEqual([[T1.title, T2.title]])
    })

    it('deux titres empilés : le plus proche de l’image', () => {
      expect(pairs([left], [H(612, ['5'], { x: 120 }), T1])).toEqual([['left', '1,2']])
    })
  })

  it('la grille d’un titre sans tailles n’est attribuée à personne : rangement ordinaire', () => {
    expect(matchHeadings([grid(585, 200, 'A')], [H(600, null)])).toEqual({ matches: [], ambiguous: [] })
  })

  it('une région dessinée seulement SOUS un titre (légende, schéma) n’est pas retenue', () => {
    expect(matchHeadings([{ ...grid(585, 200, 'A'), kind: 'reference' }], [H(600, ['1'])]).matches).toEqual([])
  })
})

describe('hasRtlAxis', () => {
  const it1 = (str, x, y = 50) => ({ str, transform: [5, 0, 0, 5, x, y] })
  it('axe décroissant, en un ou plusieurs textes', () => {
    expect(hasRtlAxis([5, 4, 3, 2, 1].map((n, i) => it1(String(n), 10 + i * 8)))).toBe(true)
    expect(hasRtlAxis([it1('12 11 10 9 8', 10)])).toBe(true)
  })
  it('axe croissant, trop court, ou répartis sur des lignes différentes : rien', () => {
    expect(hasRtlAxis([1, 2, 3, 4, 5].map((n, i) => it1(String(n), 10 + i * 8)))).toBe(false)
    expect(hasRtlAxis([4, 3, 2, 1].map((n, i) => it1(String(n), 10 + i * 8)))).toBe(false)
    expect(hasRtlAxis([5, 4, 3, 2, 1].map((n, i) => it1(String(n), 10, 50 + i * 8)))).toBe(false)
  })
})

describe('cutAboveHeadings', () => {
  // Image de 10 px de large : `ink` = lignes encrées.
  const W = 10
  const image = (h, ink) => {
    const data = new Uint8ClampedArray(W * h * 4).fill(255)
    for (const [a, b] of ink) for (let y = a; y < b; y++) data[(y * W + 5) * 4] = 0
    return data
  }
  const box = { x0: 0, y0: 0, x1: W, y1: 200 }

  it('coupe dans la bande blanche, au-dessus des numéros d’axe du second diagramme', () => {
    // Diagramme 1 : 5 à 80. Numéros d'axe du 2 : 110 à 118. Titre du 2 : 121.
    const data = image(200, [[5, 80], [110, 118], [121, 190]])
    const parts = cutAboveHeadings(data, W, box, [8, 121])
    expect(parts).toHaveLength(2)
    expect(parts[0].y1).toBe(parts[1].y0)
    expect(parts[0].y1).toBeGreaterThan(80)
    expect(parts[0].y1).toBeLessThan(110)
    expect(parts[1].y1).toBe(200)
  })

  it('un seul titre, ou aucune bande blanche : région entière', () => {
    const full = image(200, [[5, 190]])
    expect(cutAboveHeadings(full, W, box, [8])).toEqual([box])
    expect(cutAboveHeadings(full, W, box, [8, 121])).toEqual([box])
  })
})
