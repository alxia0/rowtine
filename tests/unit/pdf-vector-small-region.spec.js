// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Voie « petite région » (mini-tableau) de extractVectorRegions : une région marquée `small` par
// clusterPathBoxes est rastérisée telle quelle (`[regionPx]`), SANS découpage par gouttières
// (splitRegionGuarded) ni classification de grille (classifyGridStrict), donc kind 'reference'
// et recadrage sans marge. Le test passe par le VRAI chemin de production (getDocument et
// getOperatorList mockés, collectPathBoxes puis clusterPathBoxes réels, rendu fourni par
// __renderPageStub) et espionne les deux fonctions du module vector-regions.
//
// Si la voie small perdait son court-circuit, splitRegionGuarded serait appelée (la cellule
// ne serait plus la région entière) et classifyGridStrict aussi. Sur ce mini-tableau elle
// répondrait quand même « pas une grille » : seule l'espionne détecte ce second cas.

const { OPS, page1, spies } = vi.hoisted(() => {
  const OPS = { constructPath: 1 }
  const page1 = { view: [0, 0, 400, 400], getOperatorList: vi.fn() }
  const spies = { split: vi.fn(), classify: vi.fn() }
  return { OPS, page1, spies }
})
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  GlobalWorkerOptions: {},
  OPS,
  getDocument: () => ({ promise: Promise.resolve({ numPages: 1, getPage: () => Promise.resolve(page1) }), destroy: async () => {} }),
}))
vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url', () => ({ default: '' }))
vi.mock('@/utils/pdf-import/vector-regions', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    splitRegionGuarded: (...a) => { spies.split(...a); return actual.splitRegionGuarded(...a) },
    classifyGridStrict: (...a) => { spies.classify(...a); return actual.classifyGridStrict(...a) },
  }
})

import { extractVectorRegions } from '@/utils/pdf'

// Mini-tableau mesuré sur Boot Socks : 130 x 34 pt, 5 colonnes x 2 rangées, cases pleines plus
// filets de 0,5 pt posés case par case (37 tracés). Boîtes au format minMax [minX,minY,maxX,maxY].
const X = [181.9, 199.4, 216.9, 239.3, 256.8, 309.6]
const Y = [292.5, 304.9, 324.5]
const miniBoxes = () => {
  const cells = Y.slice(0, -1).flatMap((y, r) => X.slice(0, -1).map((x, c) => [x, y, X[c + 1], Y[r + 1]]))
  const hRules = Y.flatMap((y) => X.slice(0, -1).map((x, c) => [x, y, X[c + 1], y + 0.5]))
  const vRules = X.flatMap((x) => Y.slice(0, -1).map((y, r) => [x, y, x + 0.5, Y[r + 1]]))
  return [...cells, ...hRules, ...vRules]
}
// Grande région du test scale-desync : 12 boîtes empilées, 160 x 222 pt.
const bigBoxes = () => [0, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220].map((y) => [0, y, 160, y + 2])

function setOperatorList(boxes) {
  page1.getOperatorList.mockResolvedValue({
    fnArray: boxes.map(() => OPS.constructPath),
    argsArray: boxes.map((b) => [null, null, b]),
  })
}

// Rendu factice : treillis dense (lignes et colonnes tous les 4 px) sur le rectangle donné.
function fakeRender(w, h, rect) {
  const data = new Uint8ClampedArray(w * h * 4).fill(255)
  const ink = (x, y) => { data[(y * w + x) * 4] = 0 }
  for (let y = rect.y0; y < rect.y1; y += 4) for (let x = rect.x0; x < rect.x1; x++) ink(x, y)
  for (let x = rect.x0; x < rect.x1; x += 4) for (let y = rect.y0; y < rect.y1; y++) ink(x, y)
  const viewport = {
    width: w, height: h, scale: 2,
    convertToViewportPoint: (x, y) => [x, y],
    convertToPdfPoint: (x, y) => [x, y],
  }
  return { canvas: {}, viewport, data, width: w, height: h }
}

const FILE = { arrayBuffer: async () => new ArrayBuffer(8) }

beforeEach(() => {
  spies.split.mockClear()
  spies.classify.mockClear()
  globalThis.__pageTextBoxesStub = () => []
})
afterEach(() => {
  delete globalThis.__renderPageStub
  delete globalThis.__pageTextBoxesStub
  delete globalThis.__cropCanvasStub
})

describe('extractVectorRegions : voie petite région (mini-tableau)', () => {
  it('rastérise la région telle quelle : 1 reference, recadrage sans marge, ni découpage ni classification', async () => {
    page1.view = [0, 0, 400, 400]
    setOperatorList(miniBoxes())
    // Treillis dense sur toute la région : classifyGridStrict dirait « grille » s'il était appelé.
    globalThis.__renderPageStub = () => fakeRender(400, 400, { x0: 181, y0: 292, x1: 311, y1: 326 })
    const crops = []
    globalThis.__cropCanvasStub = (canvas, cell, pad) => { crops.push({ cell, pad }); return 'data:image/jpeg;base64,X' }

    const out = await extractVectorRegions(FILE)

    expect(out).toHaveLength(1)
    expect(out[0].kind).toBe('reference')
    expect(crops).toHaveLength(1)
    expect(crops[0].pad).toBe(0)
    // Une seule cellule égale à la région entière (bbox des tracés, arrondie au pixel).
    expect(crops[0].cell).toEqual({ x0: 181, y0: 292, x1: 311, y1: 325 })
    expect(spies.split).not.toHaveBeenCalled()
    expect(spies.classify).not.toHaveBeenCalled()
  })

  it('contraste : une grande région (160 x 222) passe bien par splitRegionGuarded et classifyGridStrict', async () => {
    page1.view = [0, 0, 200, 250]
    setOperatorList(bigBoxes())
    globalThis.__renderPageStub = () => fakeRender(200, 250, { x0: 0, y0: 0, x1: 160, y1: 222 })
    const crops = []
    globalThis.__cropCanvasStub = (canvas, cell, pad) => { crops.push({ cell, pad }); return 'data:image/jpeg;base64,X' }

    const out = await extractVectorRegions(FILE)

    expect(out).toHaveLength(1)
    expect(out[0].kind).toBe('grid')
    expect(crops[0].pad).toBeGreaterThan(0)
    expect(spies.split).toHaveBeenCalledTimes(1)
    expect(spies.classify).toHaveBeenCalledTimes(1)
  })

  it('une région qui encadre une image de grille sort avec la boîte de cette image', async () => {
    page1.view = [0, 0, 200, 250]
    setOperatorList(bigBoxes())
    globalThis.__renderPageStub = () => fakeRender(200, 250, { x0: 0, y0: 0, x1: 160, y1: 222 })
    globalThis.__cropCanvasStub = () => 'data:image/jpeg;base64,X'
    const box = { page: 1, kind: 'grid', x0: 0, y0: 0, x1: 110, y1: 222 }

    const out = await extractVectorRegions(FILE, undefined, { rasterBoxes: [box] })

    expect(out.map((r) => r.frames)).toEqual([box])
  })
})
