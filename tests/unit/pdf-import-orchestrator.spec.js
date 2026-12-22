// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/utils/pdf', () => ({
  extractPages: vi.fn(),
  extractDocMetaTitle: vi.fn().mockResolvedValue(''),
  renderPdfPageToDataUrl: vi.fn().mockResolvedValue('data:image/jpeg;base64,xxx'),
  extractImagesWithPos: vi.fn(),
  extractVectorRegions: vi.fn().mockResolvedValue([]),
  readFileAsDataUrl: vi.fn(),
}))
import { extractPages, extractDocMetaTitle, renderPdfPageToDataUrl, extractImagesWithPos, extractVectorRegions, readFileAsDataUrl } from '@/utils/pdf'
import { parsePdfLocally } from '@/utils/pdf-import'
import { patternToMd } from '@/utils/pattern-md/serialize'
import { patternFromResult } from '@/utils/import-queue'

const L = (text, o = {}) => ({ text, size: 10, bold: false, y: 0, ...o })
const FILE = { name: 'pull.pdf' }

beforeEach(() => vi.clearAllMocks())

// Page nominale : assez de texte pour passer le seuil « scanné » (≥ 50 car./page).
const NOMINAL = [[
  L('Pull Exemple', { size: 22 }),
  L('Corps', { bold: true }),
  L('Rang 1 : tricoter toutes les mailles à l’endroit.'),
  L('Rang 2 : tricoter toutes les mailles à l’envers.'),
]]

// Titres à des y réalistes (haut de page = y grand) : « Corps » est SOUS la couverture et au-dessus
// des rangs, une image posée à y entre 400 et 780 précède le premier titre (aucune section active).
const PAGE_AVEC_TITRE = () => [[
  L('Pull Exemple', { size: 22, y: 780 }),
  L('Corps', { bold: true, y: 400 }),
  L('Rang 1 : tricoter toutes les mailles à l’endroit.', { y: 380 }),
  L('Rang 2 : tricoter toutes les mailles à l’envers.', { y: 360 }),
]]

describe('parsePdfLocally', () => {
  it('parcours nominal : reader + photo de couverture', async () => {
    extractPages.mockResolvedValue(NOMINAL)
    const out = await parsePdfLocally(FILE)
    expect(out.scanned).toBe(false)
    expect(out.pattern.photos).toEqual(['data:image/jpeg;base64,xxx'])
    expect(renderPdfPageToDataUrl).toHaveBeenCalledWith(FILE, 1, 800, expect.objectContaining({ crop: expect.any(Function) }))
  })

  // Câblage CÔTÉ APP (spaced-title) : la fiche d'identité du PDF, extraite via
  // extractDocMetaTitle (src/utils/pdf.js), doit atteindre buildReaderFromPages pour
  // recoller un titre de couverture écrit lettre par lettre. Sans ce témoin, un banc vert
  // ne prouve rien du chemin APP (cf. node.mjs, câblé et testé séparément côté banc) : une
  // app cassée (getMetadata indisponible, wiring défait) resterait invisible ici, puisque
  // le double garde-fou best-effort (extractDocMetaTitle + le try/catch de l'orchestrateur)
  // absorbe silencieusement toute erreur.
  it('passe la fiche d’identite du PDF au coeur : titre interlettre recolle (cablage APP)', async () => {
    extractPages.mockResolvedValue([[
      L('M I A C A R D I G A N', { size: 28.1, y: 753.8 }),
      L('Share your version of the Mia Cardigan on social media with hashtags', { y: 200 }),
    ], [
      L('Sizes:', { y: 780 }),
      L('Rang 1 : tricoter toutes les mailles à l’endroit.', { y: 766 }),
    ]])
    extractDocMetaTitle.mockResolvedValue('Microsoft Word - Mia Cardigan (English) v1.1.docx')
    const out = await parsePdfLocally(FILE)
    expect(out.pattern.name).toBe('Mia Cardigan')
  })

  it('émet les phases de progression (extract → parse → images → assemble)', async () => {
    extractPages.mockResolvedValue(NOMINAL)
    extractImagesWithPos.mockResolvedValue([])
    const phases = []
    await parsePdfLocally(FILE, { onProgress: (e) => phases.push(e.phase) })
    expect(phases).toContain('extract')
    expect(phases).toContain('parse')
    expect(phases).toContain('images')
    expect(phases).toContain('assemble')
    // extract vient avant images
    expect(phases.indexOf('extract')).toBeLessThan(phases.indexOf('images'))
  })
  it('PDF scanné (texte quasi nul) → rejected scanned, scanned:true, pas de pattern', async () => {
    extractPages.mockResolvedValue([[L('x')], []])
    const out = await parsePdfLocally(FILE)
    expect(out.rejected).toEqual({ reason: 'scanned', detail: null })
    expect(out.scanned).toBe(true)
    expect(out.pattern).toBeNull()
  })
  it('pas un patron (notice de couture) → refus AVANT l’assemblage : ni images, ni lecture du PDF', async () => {
    extractPages.mockResolvedValue([[
      L('Robe Capucine', { size: 22 }),
      L('Valeurs de couture de 1 cm comprises.'),
      L('Placer les pièces sur le droit-fil du tissu.'),
      L('Coudre endroit contre endroit, puis surfiler les bords.'),
      L('Entoilage thermocollant : 50 cm.'),
    ]])
    const out = await parsePdfLocally(FILE)
    expect(out.rejected).toEqual({ reason: 'notPattern', detail: 'otherCraft' })
    expect(out.notPattern).toBe(true)
    expect(out.notPatternReason).toBe('otherCraft')
    expect(out.scanned).toBe(false)
    expect(out.pattern).toBeNull()
    expect(out.blocking).toBeNull()
    expect(extractImagesWithPos).not.toHaveBeenCalled()
    expect(readFileAsDataUrl).not.toHaveBeenCalled()
  })
  it('parcours nominal : rejected null, notPattern false, multiPattern jamais dans blocking en variante A', async () => {
    extractPages.mockResolvedValue(NOMINAL)
    const out = await parsePdfLocally(FILE)
    expect(out.rejected).toBeNull()
    expect(out.notPattern).toBe(false)
    expect(out.notPatternReason).toBeNull()
    expect(out.blocking.reasons).not.toContain('multiPattern')
  })
  it('repli extraction impossible : rejected null (ce n’est pas un refus)', async () => {
    extractPages.mockRejectedValue(new Error('worker indisponible'))
    const out = await parsePdfLocally(FILE)
    expect(out.rejected).toBeNull()
  })
  it('échec du rendu de couverture toléré (best-effort)', async () => {
    extractPages.mockResolvedValue(NOMINAL)
    renderPdfPageToDataUrl.mockRejectedValue(new Error('canvas'))
    const out = await parsePdfLocally(FILE)
    expect(out.pattern.photos).toEqual([])
  })
  it('échec total d’extraction → repli : patron au nom du fichier (spec §8)', async () => {
    extractPages.mockRejectedValue(new Error('worker indisponible'))
    const out = await parsePdfLocally(FILE)
    expect(out.scanned).toBe(false)
    expect(out.pattern.name).toBe('pull')
    expect(out.pattern.source).toContain('texte non extrait')
    expect(out.confidence.level).toBe('low')
  })
  it('échec d’extraction mais lecture fichier OK → le repli retient quand même le PDF', async () => {
    extractPages.mockRejectedValue(new Error('worker indisponible'))
    readFileAsDataUrl.mockResolvedValue('data:application/pdf;base64,PDF')
    const out = await parsePdfLocally(FILE)
    expect(out.pattern.pdf).toBe('data:application/pdf;base64,PDF')
    expect(out.pattern.gallery).toEqual([])
  })
  it('alimente pattern.pdf et pattern.gallery (best-effort)', async () => {
    extractPages.mockResolvedValue(NOMINAL)
    readFileAsDataUrl.mockResolvedValue('data:application/pdf;base64,PDF')
    // Image très haut de page (y=5000) : aucune ligne d'ancrage au-dessus → reste en galerie
    // (x,y retirés par associateImages).
    extractImagesWithPos.mockResolvedValue([{ src: 'data:image/png;base64,IMG', page: 1, x: 0, y: 5000, w: 400, h: 300 }])
    const out = await parsePdfLocally(FILE)
    expect(out.pattern.pdf).toBe('data:application/pdf;base64,PDF')
    expect(out.pattern.gallery).toEqual([{ src: 'data:image/png;base64,IMG', page: 1, w: 400, h: 300 }])
  })
  it('reste best-effort si pdf/images échouent', async () => {
    extractPages.mockResolvedValue(NOMINAL)
    readFileAsDataUrl.mockRejectedValue(new Error('x'))
    extractImagesWithPos.mockRejectedValue(new Error('y'))
    const out = await parsePdfLocally(FILE)
    expect(out.pattern.pdf).toBe('')
    expect(out.pattern.gallery).toEqual([])
  })

  // (E — Cella) : extractImagesWithPos classe désormais certaines images raster kind:'grid'.
  // Elles doivent suivre le même sort que les grilles vectorielles : promotion en
  // section diagramme INTERACTIVE, pas simple image de galerie/ancrage.
  // (M3 : titres à des y réalistes, l'image-grille est SOUS le titre « Corps » : une section est active.)
  it('image raster kind:grid → promue en diagramme interactif ; image simple → galerie ; pas de doublon (E)', async () => {
    extractPages.mockResolvedValue(PAGE_AVEC_TITRE())
    extractImagesWithPos.mockResolvedValue([
      { src: 'data:image/png;base64,GRIDIMG', page: 1, x: 100, y: 200, w: 200, h: 200, kind: 'grid' },
      // Image simple très haut de page (y=5000) : aucune ligne d'ancrage au-dessus → galerie.
      { src: 'data:image/png;base64,PLAIN', page: 1, x: 0, y: 5000, w: 400, h: 300 },
    ])
    const out = await parsePdfLocally(FILE)
    const diag = out.reader.sections.find((s) => s.kind === 'diagramme')
    expect(diag).toBeTruthy()
    expect(diag.chart.img).toBe('data:image/png;base64,GRIDIMG')
    // Dédup : l'image-grille n'apparaît NI en galerie NI en step.imgs (elle n'est plus une simple image).
    expect(out.pattern.gallery.some((g) => g.src === 'data:image/png;base64,GRIDIMG')).toBe(false)
    expect(
      out.reader.sections.some((s) => s.steps.some((st) => (st.imgs || []).includes('data:image/png;base64,GRIDIMG'))),
    ).toBe(false)
    // L'image simple, elle, suit l'ancrage habituel (ici : galerie, faute de ligne d'ancrage).
    expect(out.pattern.gallery.some((g) => g.src === 'data:image/png;base64,PLAIN')).toBe(true)
  })

  it('image-grille promue → pas de repli page-entière redondant, même si une page évoque un diagramme (E)', async () => {
    const withChartHint = [PAGE_AVEC_TITRE()[0], [L('Diagramme point mousse')]]
    extractPages.mockResolvedValue(withChartHint)
    extractImagesWithPos.mockResolvedValue([
      { src: 'data:image/png;base64,GRIDIMG', page: 1, x: 100, y: 200, w: 200, h: 200, kind: 'grid' },
    ])
    const out = await parsePdfLocally(FILE)
    expect(out.reader.sections.some((s) => s.kind === 'diagramme')).toBe(true)
    // Sans la mise à jour de la condition de repli, detectChartPage aurait aussi déclenché
    // reader.chart page-entière (page 2 matche CHART_HINT_RE) — désormais évité.
    expect(out.reader.chart == null || out.reader.chart.img == null).toBe(true)
  })

  // M3 (vérification images/diagrammes du 26/09, Love for Squares p3) : une photo à carreaux passe
  // le classifieur de grille. Sans section active à sa position (elle précède le premier titre de
  // section), elle n'a pas d'endroit où être suivie : elle ne devient PAS un diagramme interactif
  // (avant : « Diagramme 1 » relégué en fin de patron). Image ordinaire : rien n'est perdu.
  // Titres à des y réalistes (haut de page = y grand) : « Corps » est SOUS la photo.
  const toutesLesImages = (out) => [
    ...out.pattern.gallery.map((g) => g.src),
    ...out.reader.sections.flatMap((s) => s.steps.flatMap((st) => st.imgs || [])),
  ]

  it('M3 : image-grille AVANT le premier titre de section (photo à carreaux) → pas de diagramme, image conservée', async () => {
    extractPages.mockResolvedValue(PAGE_AVEC_TITRE())
    extractImagesWithPos.mockResolvedValue([
      { src: 'data:image/png;base64,PHOTO', page: 1, x: 100, y: 600, w: 185, h: 185, kind: 'grid' },
    ])
    const out = await parsePdfLocally(FILE)
    expect(out.reader.sections.some((s) => s.kind === 'diagramme')).toBe(false)
    expect(toutesLesImages(out)).toContain('data:image/png;base64,PHOTO')
  })

  it('M3 : image-grille SOUS un titre de section → toujours promue (le garde ne touche pas les vrais diagrammes)', async () => {
    extractPages.mockResolvedValue(PAGE_AVEC_TITRE())
    extractImagesWithPos.mockResolvedValue([
      { src: 'data:image/png;base64,VRAIGRID', page: 1, x: 100, y: 200, w: 300, h: 300, kind: 'grid' },
    ])
    const out = await parsePdfLocally(FILE)
    const diag = out.reader.sections.find((s) => s.kind === 'diagramme')
    expect(diag?.chart.img).toBe('data:image/png;base64,VRAIGRID')
  })

  it('M3 : région vectorielle kind:grid avant le premier titre → même règle (image de référence, pas de diagramme)', async () => {
    extractPages.mockResolvedValue(PAGE_AVEC_TITRE())
    extractImagesWithPos.mockResolvedValue([])
    extractVectorRegions.mockResolvedValue([
      { src: 'data:image/png;base64,VGRID', page: 1, x: 100, y: 600, w: 185, h: 185, kind: 'grid' },
    ])
    try {
      const out = await parsePdfLocally(FILE)
      expect(out.reader.sections.some((s) => s.kind === 'diagramme')).toBe(false)
      expect(toutesLesImages(out)).toContain('data:image/png;base64,VGRID')
    } finally {
      extractVectorRegions.mockResolvedValue([]) // ne pas fuir vers les tests suivants
    }
  })

  // M7 : le repli pleine page (aucune région, aucune grille raster, une page « diagramme ») posait
  // `reader.chart` sans étape {chart} : le Lecteur ne rend un diagramme que pour une étape {chart},
  // patternToMd ne l'écrit que là. Le repli devient une section « Diagramme » visible et sauvée.
  it('M7 : repli page-entière → section diagramme avec étape {chart}, écrite dans le Rowtine-MD', async () => {
    extractPages.mockResolvedValue([NOMINAL[0], [L('Diagramme point mousse')]])
    extractImagesWithPos.mockResolvedValue([])
    renderPdfPageToDataUrl.mockResolvedValue('data:image/jpeg;base64,PAGEDIAG')
    const out = await parsePdfLocally(FILE)
    const diag = out.reader.sections.find((s) => s.kind === 'diagramme')
    expect(diag).toBeTruthy()
    expect(diag.steps.some((st) => st.chart === true)).toBe(true)
    expect(diag.chart.img).toBe('data:image/jpeg;base64,PAGEDIAG')
    // Comme l'app (currentPattern) : le reader assemblé est posé DANS le patron avant la sérialisation.
    const md = patternToMd(patternFromResult(out))
    expect(md.md).toContain('![Diagramme](')
    expect(md.files).toHaveLength(1)
  })

  it('M7 : le repli garde le compteur de répétitions détecté et ne laisse pas de reader.chart orphelin', async () => {
    extractPages.mockResolvedValue([NOMINAL[0], [L('Diagramme : répéter le motif 4 fois')]])
    extractImagesWithPos.mockResolvedValue([])
    renderPdfPageToDataUrl.mockResolvedValue('data:image/jpeg;base64,PAGEDIAG')
    const out = await parsePdfLocally(FILE)
    const diag = out.reader.sections.find((s) => s.kind === 'diagramme')
    expect(diag.chart.reps).toBe(4)
    expect(out.reader.chart == null).toBe(true) // un seul endroit : la section
  })

  it('M7 : pas de doublon quand une grille ou une région existe déjà', async () => {
    extractPages.mockResolvedValue([PAGE_AVEC_TITRE()[0], [L('Diagramme point mousse')]])
    extractImagesWithPos.mockResolvedValue([
      { src: 'data:image/png;base64,GRID', page: 1, x: 100, y: 200, w: 300, h: 300, kind: 'grid' },
    ])
    renderPdfPageToDataUrl.mockResolvedValue('data:image/jpeg;base64,PAGEDIAG')
    const out = await parsePdfLocally(FILE)
    expect(out.reader.sections.filter((s) => s.kind === 'diagramme')).toHaveLength(1)
    expect(out.reader.sections.some((s) => s.chart?.img === 'data:image/jpeg;base64,PAGEDIAG')).toBe(false)
  })
})

describe('parsePdfLocally avec pages choisies', () => {
  const TWO = [NOMINAL[0], NOMINAL[0]]

  // Protège : sans sélection, aucune sélection de pages ne part vers l'extraction (seul le tableau
  // des zones de symboles est transmis à extractPages).
  it('sans pages : appels inchangés', async () => {
    extractPages.mockResolvedValue(NOMINAL)
    extractImagesWithPos.mockResolvedValue([])
    await parsePdfLocally(FILE)
    expect(extractPages.mock.calls[0]).toHaveLength(3)
    expect(extractPages.mock.calls[0][2]).toEqual({ symbolZones: [] })
    expect(extractImagesWithPos.mock.calls[0]).toHaveLength(2)
    expect(extractVectorRegions.mock.calls[0][2]).toEqual({ rasterBoxes: [], extraRegions: [] })
  })

  // Protège : l'extraction ne lit que les pages choisies, triées et sans doublon.
  it('transmet les pages normalisées à chaque extraction', async () => {
    extractPages.mockResolvedValue(TWO)
    extractImagesWithPos.mockResolvedValue([])
    await parsePdfLocally(FILE, { pages: [7, 3, 7] })
    expect(extractPages.mock.calls[0][2]).toEqual({ pageNumbers: [3, 7], symbolZones: [] })
    expect(extractImagesWithPos.mock.calls[0][2]).toEqual({ pageNumbers: [3, 7] })
    expect(extractVectorRegions.mock.calls[0][2]).toEqual({ rasterBoxes: [], extraRegions: [], pageNumbers: [3, 7] })
  })

  // Protège : la couverture est la première page choisie, pas la page 1 du recueil.
  it('couverture rendue depuis la première page choisie', async () => {
    extractPages.mockResolvedValue(TWO)
    extractImagesWithPos.mockResolvedValue([])
    await parsePdfLocally(FILE, { pages: [3, 7] })
    expect(renderPdfPageToDataUrl).toHaveBeenCalledWith(FILE, 3, 800, expect.objectContaining({ crop: expect.any(Function) }))
  })

  // Protège : une image de la galerie garde son numéro de page dans le PDF complet.
  it('galerie aux numéros réels', async () => {
    extractPages.mockResolvedValue(TWO)
    // Image répétée (décoration) sur la 2e page choisie (page réelle 7) : elle finit en galerie, pas dans le fil.
    extractImagesWithPos.mockResolvedValue([{ src: 'data:image/png;base64,A', page: 7, x: 0, y: 100, w: 400, h: 300, repeated: true }])
    const out = await parsePdfLocally(FILE, { pages: [3, 7] })
    const pagesInGallery = out.pattern.gallery.map((g) => g.page)
    expect(pagesInGallery).toContain(7)
  })
})

// Creamohne p5 à p7 (câblage APP) : la zone de police de symboles relevée par extractPages (page
// RÉELLE du PDF) devient une section de diagramme, et son image (région `symbolFont` de
// extractVectorRegions) en devient le diagramme, y compris sur une partie du PDF (pages 1..k).
describe('parsePdfLocally : zone de police de symboles', () => {
  const PAGES = [
    [L('Pull Exemple', { size: 22 }), L('Corps', { bold: true, y: 700 }), L('Rang 1 : tricoter toutes les mailles à l’endroit.', { y: 680 })],
    [L('Chart-E', { y: 444 }), L('Chart-D', { y: 344 }), L('Copyright 2015. This work is licensed under Creative Commons.', { size: 6, y: 47 })],
  ]
  const ZONE = { x0: 40, y0: 300, x1: 760, y1: 527 }

  it('la section de zone porte l’image de sa zone', async () => {
    extractPages.mockImplementation(async (_f, _cb, { pageNumbers, symbolZones }) => {
      symbolZones.push({ page: pageNumbers ? pageNumbers[1] : 2, ...ZONE })
      return PAGES
    })
    extractImagesWithPos.mockResolvedValue([])
    extractVectorRegions.mockImplementation(async (_f, _cb, { pageNumbers }) => [
      { src: 'data:zone', page: pageNumbers ? pageNumbers[1] : 2, x: 40, y: 527, w: 960, h: 303, kind: 'reference', symbolFont: true },
    ])
    for (const opts of [{}, { pages: [4, 9] }]) {
      const out = await parsePdfLocally(FILE, opts)
      const sec = out.reader.sections.find((s) => s.title === 'Chart-E · Chart-D')
      expect(sec?.chart?.img).toBe('data:zone')
      expect(out.symbolZoneSections).toBeUndefined()
    }
  })

  // Knits-to-Wear p63 à p66 : une zone couverte par un regroupement de tracés gardé est écartée par
  // mergeExtraRegions, aucune image `symbolFont` n'en sort. Le texte doit alors rester exactement
  // celui d'avant ce chantier (titres et placement), comme sans zone.
  it('une zone sans image symbolFont donne exactement la sortie sans zone', async () => {
    extractImagesWithPos.mockResolvedValue([])
    extractVectorRegions.mockResolvedValue([
      { src: 'data:cluster', page: 2, x: 40, y: 527, w: 960, h: 303, kind: 'reference' },
    ])
    extractPages.mockImplementation(async () => PAGES)
    const plain = await parsePdfLocally(FILE)
    extractPages.mockImplementation(async (_f, _cb, { symbolZones }) => {
      symbolZones.push({ page: 2, ...ZONE })
      return PAGES
    })
    const zoned = await parsePdfLocally(FILE)
    expect(zoned.reader.sections).toEqual(plain.reader.sections)
    expect(zoned.reader.sections.map((s) => s.title)).not.toContain('Chart-E · Chart-D')
  })

  // Revue du lot : la boîte d'une zone couvre souvent la page entière. Une photo raster dont plus
  // du quart tombe dedans ne doit pas faire écarter l'image de la zone (regionOverPhoto) : un
  // diagramme en police de symboles n'est pas un rendu de la photo.
  it('une photo raster sous la boîte de la zone n’écarte pas son image', async () => {
    extractPages.mockImplementation(async (_f, _cb, { symbolZones }) => {
      symbolZones.push({ page: 2, ...ZONE })
      return PAGES
    })
    extractImagesWithPos.mockResolvedValue([
      { src: 'data:photo', page: 2, x: 100, y: 500, w: 200, h: 150 },
    ])
    extractVectorRegions.mockResolvedValue([
      { src: 'data:zone', page: 2, x: 40, y: 527, w: 960, h: 303, kind: 'reference', symbolFont: true },
    ])
    const out = await parsePdfLocally(FILE)
    const sec = out.reader.sections.find((s) => s.title === 'Chart-E · Chart-D')
    expect(sec?.chart?.img).toBe('data:zone')
  })

  // Revue du lot : pas de section de zone en page 1 (la couverture en montre déjà l'image).
  it('une zone en page 1 ne donne pas de section : sortie identique à celle sans zone', async () => {
    const one = [[...PAGES[1], ...PAGES[0]]]
    extractImagesWithPos.mockResolvedValue([])
    extractVectorRegions.mockResolvedValue([
      { src: 'data:zone', page: 1, x: 40, y: 527, w: 960, h: 303, kind: 'reference', symbolFont: true },
    ])
    extractPages.mockImplementation(async () => one)
    const plain = await parsePdfLocally(FILE)
    extractPages.mockImplementation(async (_f, _cb, { symbolZones }) => {
      symbolZones.push({ page: 1, ...ZONE })
      return one
    })
    const zoned = await parsePdfLocally(FILE)
    expect(zoned.reader.sections).toEqual(plain.reader.sections)
  })

  // L'assemblage pose `consumed` sur des lignes (auteur, glossaire en colonnes). Refait sans les
  // zones sans image, il doit repartir de lignes neuves : aucun assemblage ne modifie les pages lues.
  it('les pages lues ne sont jamais modifiées par l’assemblage, refait ou non', async () => {
    const pages = [[L('Pull Exemple', { size: 22 }), L('Design: Jane Doe', { y: 760 }), ...PAGES[0].slice(1)], PAGES[1]]
    extractImagesWithPos.mockResolvedValue([])
    extractVectorRegions.mockResolvedValue([])
    extractPages.mockImplementation(async (_f, _cb, { symbolZones }) => {
      symbolZones.push({ page: 2, ...ZONE })
      return pages
    })
    const out = await parsePdfLocally(FILE)
    expect(out.pattern.author).toBe('Jane Doe')
    expect(pages.flat().filter((l) => 'consumed' in l)).toEqual([])
  })
})
