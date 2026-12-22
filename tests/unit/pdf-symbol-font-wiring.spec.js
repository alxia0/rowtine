// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'

// Branchement de readPageText dans extractPages : le texte d'une police de symboles est retiré
// des lignes, et la zone de la page est remontée par l'option `symbolZones`. pdfjs est mocké
// (getDocument), le reste du chemin (readPageText, pageToLines) est le vrai.

// `spies.impl` : remplacements facultatifs (fusion, découpage, classement) posés par un test.
const { docRef, spies } = vi.hoisted(() => ({ docRef: { current: null }, spies: { split: vi.fn(), classify: vi.fn(), impl: {} } }))
vi.mock('@/utils/pdf-import/vector-regions', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    clusterPathBoxes: (...a) => (spies.impl.cluster || actual.clusterPathBoxes)(...a),
    mergeExtraRegions: (...a) => (spies.impl.merge || actual.mergeExtraRegions)(...a),
    splitRegionGuarded: (...a) => { spies.split(...a); return (spies.impl.split || actual.splitRegionGuarded)(...a) },
    classifyGridStrict: (...a) => { spies.classify(...a); return (spies.impl.classify || actual.classifyGridStrict)(...a) },
  }
})
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  GlobalWorkerOptions: {},
  OPS: {},
  getDocument: () => ({ promise: Promise.resolve(docRef.current), destroy: async () => {} }),
}))
vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url', () => ({ default: '' }))

import { extractPages, extractVectorRegions } from '@/utils/pdf'
import { pageToLines } from '@/utils/pdf-import/blocks'

const GLYPH = ''
const REAL_NAMES = { f1: 'FAAAAA+kunststricken', f2: 'Calibri-Bold', f3: 'Calibri' }
const STYLES = { f1: { fontFamily: 'sans-serif' }, f2: { fontFamily: 'sans-serif' }, f3: { fontFamily: 'sans-serif' } }

const item = (str, fontName, x, y, w = str.length * 5) => ({
  str, fontName, dir: 'ltr', transform: [10, 0, 0, 10, x, y], width: w, height: 10, hasEOL: false,
})

// Page ordinaire : deux lignes de texte, aucune police candidate.
const plainItems = () => [item('Materiel', 'f3', 50, 700), item('Rang 1 : 10 mailles', 'f3', 50, 680)]

// Page à diagramme : 4 000 glyphes de la police de symboles plus un titre en gras.
const chartItems = () => [
  item('Chart-E', 'f2', 50, 750),
  ...Array.from({ length: 4000 }, (_, i) => item(GLYPH, 'f1', 100 + (i % 80) * 5, 100 + Math.floor(i / 80) * 12)),
]

// Fausse page. `resolved` : polices déjà résolues dans commonObjs (aucun minuteur en jeu).
function fakePage(items, { names = REAL_NAMES } = {}) {
  return {
    view: [0, 0, 595, 842],
    getTextContent: async () => ({ items, styles: STYLES }),
    getOperatorList: async () => ({ fnArray: [], argsArray: [] }),
    commonObjs: {
      has: (n) => n in names,
      get: (n, cb) => {
        const font = names[n] ? { name: names[n] } : undefined
        if (typeof cb === 'function') { cb(font); return undefined }
        return font
      },
    },
  }
}

function setDoc(pages) {
  docRef.current = { numPages: pages.length, getPage: async (n) => pages[n - 1] }
}
const file = { arrayBuffer: async () => new ArrayBuffer(8) }
const texts = (lines) => lines.map((l) => l.text).join('\n')

describe('extractPages : police de symboles', () => {
  it('retire le texte des symboles de la page 2 et garde le titre', async () => {
    setDoc([fakePage(plainItems()), fakePage(chartItems())])
    const pages = await extractPages(file)
    expect(texts(pages[1])).not.toContain(GLYPH)
    expect(texts(pages[1])).toContain('Chart-E')
  })

  it('laisse la page 1 (sans police candidate) strictement inchangée', async () => {
    setDoc([fakePage(plainItems()), fakePage(chartItems())])
    const pages = await extractPages(file)
    expect(pages[0]).toEqual(pageToLines(plainItems(), STYLES, { pageWidth: 595 }))
  })

  it('remonte exactement une zone, page 2, boîte non vide', async () => {
    setDoc([fakePage(plainItems()), fakePage(chartItems())])
    const symbolZones = []
    await extractPages(file, undefined, { symbolZones })
    expect(symbolZones).toHaveLength(1)
    const z = symbolZones[0]
    expect(z.page).toBe(2)
    expect(z.x0).toBeLessThan(z.x1)
    expect(z.y0).toBeLessThan(z.y1)
  })

  it('avec pageNumbers [2], la zone porte le numéro réel du PDF', async () => {
    setDoc([fakePage(plainItems()), fakePage(chartItems())])
    const symbolZones = []
    const pages = await extractPages(file, undefined, { pageNumbers: [2], symbolZones })
    expect(pages).toHaveLength(1)
    expect(symbolZones.map((z) => z.page)).toEqual([2])
  })

  it('retire le texte même sans symbolZones', async () => {
    setDoc([fakePage(chartItems())])
    const pages = await extractPages(file)
    expect(texts(pages[0])).not.toContain(GLYPH)
  })
})

describe('extractVectorRegions : zones de police de symboles', () => {
  afterEach(() => {
    delete globalThis.__renderPageStub
    delete globalThis.__pageTextBoxesStub
    delete globalThis.__cropCanvasStub
    spies.impl = {}
  })

  const renderStub = () => {
    const w = 1190, h = 1684
    return {
      canvas: {}, width: w, height: h, scale: 2, data: new Uint8ClampedArray(w * h * 4).fill(255),
      viewport: {
        width: w, height: h, scale: 2,
        convertToViewportPoint: (x, y) => [x * 2, h - y * 2],
        convertToPdfPoint: (x, y) => [x / 2, (h - y) / 2],
      },
    }
  }

  // Un cluster découpé en deux blocs : le bloc de gauche (x0 = 200 px) est une grille, l'autre non.
  async function renderCluster(cluster) {
    setDoc([fakePage([])])
    globalThis.__pageTextBoxesStub = () => []
    globalThis.__renderPageStub = renderStub
    globalThis.__cropCanvasStub = () => 'data:image/jpeg;base64,X'
    spies.impl.merge = () => [cluster]
    spies.impl.split = () => [{ x0: 200, y0: 900, x1: 400, y1: 1284 }, { x0: 400, y0: 900, x1: 600, y1: 1284 }]
    spies.impl.classify = (data, width, cell) => cell.x0 === 200
    return extractVectorRegions(file, null, {})
  }
  const cluster = { page: 1, x0: 100, y0: 200, x1: 300, y1: 400, count: 10 }

  it('le plafond de régions garde les clusters denses au-delà du 24e et écarte le bruit (Knits-to-Wear p101)', async () => {
    // 30 pages, un cluster par page : les 24 premiers peu denses, puis p25 à p27 denses, p28 à p30 du bruit.
    setDoc(Array.from({ length: 30 }, () => fakePage([])))
    globalThis.__pageTextBoxesStub = () => []
    globalThis.__renderPageStub = renderStub
    globalThis.__cropCanvasStub = () => 'data:image/jpeg;base64,X'
    spies.impl.cluster = () => Array.from({ length: 30 }, (_, i) => ({
      page: i + 1, x0: 100, y0: 200, x1: 300, y1: 400, count: i < 24 ? 12 : i < 27 ? 1500 : 12,
    }))
    spies.impl.split = () => [{ x0: 200, y0: 900, x1: 400, y1: 1284 }]
    spies.impl.classify = () => true
    const out = await extractVectorRegions(file, null, {})
    expect(out.map((r) => r.page)).toEqual(Array.from({ length: 27 }, (_, i) => i + 1))
  })

  it('la borne dure du plafond est REGION_HARD_MAX (48) : 60 clusters denses donnent 48 régions', async () => {
    setDoc(Array.from({ length: 60 }, () => fakePage([])))
    globalThis.__pageTextBoxesStub = () => []
    globalThis.__renderPageStub = renderStub
    globalThis.__cropCanvasStub = () => 'data:image/jpeg;base64,X'
    spies.impl.cluster = () => Array.from({ length: 60 }, (_, i) => ({ page: i + 1, x0: 100, y0: 200, x1: 300, y1: 400, count: 1500 }))
    spies.impl.split = () => [{ x0: 200, y0: 900, x1: 400, y1: 1284 }]
    spies.impl.classify = () => true
    const out = await extractVectorRegions(file, null, {})
    expect(out.map((r) => r.page)).toEqual(Array.from({ length: 48 }, (_, i) => i + 1))
  })

  it('un cluster gridOnly n\'émet que ses blocs grille', async () => {
    const out = await renderCluster({ ...cluster, gridOnly: true })
    expect(out.map((r) => r.kind)).toEqual(['grid'])
    expect(out[0]).toMatchObject({ page: 1, x: 100 })
  })

  it('témoin : le même cluster sans gridOnly émet aussi son bloc non grille', async () => {
    const out = await renderCluster(cluster)
    expect(out.map((r) => r.kind)).toEqual(['grid', 'reference'])
  })

  it('une zone sur une page sans aucun trace donne une image reference a sa position', async () => {
    spies.split.mockClear(); spies.classify.mockClear()
    setDoc([fakePage([])]) // 595 x 842, aucun trace
    globalThis.__pageTextBoxesStub = () => []
    globalThis.__renderPageStub = () => {
      const w = 1190, h = 1684
      return {
        canvas: {}, width: w, height: h, scale: 2, data: new Uint8ClampedArray(w * h * 4).fill(255),
        viewport: {
          width: w, height: h, scale: 2,
          convertToViewportPoint: (x, y) => [x * 2, h - y * 2],
          convertToPdfPoint: (x, y) => [x / 2, (h - y) / 2],
        },
      }
    }
    globalThis.__cropCanvasStub = () => 'data:image/jpeg;base64,X'
    const zone = { page: 1, x0: 100, y0: 200, x1: 300, y1: 400 }

    const out = await extractVectorRegions(file, null, { extraRegions: [zone] })

    expect(out).toHaveLength(1)
    // Provenance gardée (Creamohne p5 à p7) : l'image va dans la section de zone de sa page.
    expect(out[0]).toMatchObject({ kind: 'reference', page: 1, x: 100, y: 400, symbolFont: true })
    expect(spies.split).not.toHaveBeenCalled()
    expect(spies.classify).not.toHaveBeenCalled()
  })
})
