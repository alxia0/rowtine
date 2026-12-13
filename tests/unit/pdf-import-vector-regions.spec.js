import { describe, it, expect } from 'vitest'
import { mergeExtraRegions, clusterPathBoxes, findGutters, computeInkProfile, splitRegionGuarded, isGridCell } from '@/utils/pdf-import/vector-regions'

describe('clusterPathBoxes — regroupement', () => {
  it('fusionne des tracés proches (< gap) en une région', () => {
    const boxes = [
      { page: 1, x0: 100, y0: 200, x1: 200, y1: 210 },
      { page: 1, x0: 100, y0: 215, x1: 200, y1: 225 }, // 5 pt au-dessus
    ]
    const regions = clusterPathBoxes(boxes, { gap: 24, minPaths: 1, minW: 0, minH: 0 })
    expect(regions).toHaveLength(1)
    expect(regions[0]).toMatchObject({ page: 1, x0: 100, y0: 200, x1: 200, y1: 225, count: 2 })
  })

  it('sépare deux grilles éloignées (> gap) sur la même page', () => {
    const boxes = [
      { page: 1, x0: 100, y0: 100, x1: 200, y1: 200 },
      { page: 1, x0: 100, y0: 400, x1: 200, y1: 500 }, // 200 pt plus haut
    ]
    const regions = clusterPathBoxes(boxes, { gap: 24, minPaths: 1, minW: 0, minH: 0 })
    expect(regions).toHaveLength(2)
  })

  it('ne fusionne jamais des tracés de pages différentes', () => {
    const boxes = [
      { page: 1, x0: 100, y0: 100, x1: 200, y1: 200 },
      { page: 2, x0: 100, y0: 100, x1: 200, y1: 200 },
    ]
    const regions = clusterPathBoxes(boxes, { gap: 999, minPaths: 1, minW: 0, minH: 0 })
    expect(regions).toHaveLength(2)
  })
})

describe('clusterPathBoxes — filtres', () => {
  it('rejette une région trop petite (< minW/minH)', () => {
    const boxes = [{ page: 1, x0: 0, y0: 0, x1: 20, y1: 10 }]
    expect(clusterPathBoxes(boxes, { minW: 150, minH: 40, minPaths: 1 })).toHaveLength(0)
  })

  it('rejette une région trop peu dense (count < minPaths)', () => {
    const boxes = [{ page: 1, x0: 0, y0: 0, x1: 300, y1: 300 }]
    expect(clusterPathBoxes(boxes, { minPaths: 8, minW: 0, minH: 0 })).toHaveLength(0)
  })

  it('rejette un cadre ≈ pleine page', () => {
    const boxes = Array.from({ length: 10 }, (_, i) => ({
      page: 1, x0: 5, y0: 5 + i, x1: 590, y1: 835 - i,
    }))
    const out = clusterPathBoxes(boxes, {
      minPaths: 1, minW: 0, minH: 0, gap: 999,
      pageArea: { 1: 595 * 842 }, fullPageRatio: 0.9,
    })
    expect(out).toHaveLength(0)
  })
})

describe('clusterPathBoxes — pré-filtre par tracé (régression bug Phildar : 0 région)', () => {
  it('un tracé de fond pleine-page n’agglomère pas les grilles denses', () => {
    const pageArea = { 1: 561 * 808 }
    // Grand cadre de fond quasi pleine-page (~97 %) + deux grilles denses séparées par
    // un vrai gap vertical. Sans pré-filtre PAR TRACÉ, le fond fusionne tout en un cluster
    // pleine-page ensuite rejeté → 0 région (bug device : aucun diagramme n’apparaît).
    const bg = { page: 1, x0: 5, y0: 5, x1: 556, y1: 803 }
    const grilleA = Array.from({ length: 12 }, (_, i) => ({ page: 1, x0: 80, y0: 60 + i, x1: 300, y1: 200 - i }))
    const grilleB = Array.from({ length: 12 }, (_, i) => ({ page: 1, x0: 80, y0: 420 + i, x1: 300, y1: 560 - i }))
    const regions = clusterPathBoxes([bg, ...grilleA, ...grilleB], { pageArea, minPaths: 8 })
    expect(regions).toHaveLength(2)
  })

  it('garde une grille dense couvrant >90 % de la page (cas Phildar p.3)', () => {
    // Beaucoup de petits tracés (chacun bien en-deçà du seuil pleine-page → survivent au
    // pré-filtre par tracé) empilés sur presque toute la page : leur UNION est quasi pleine
    // page, mais c'est un vrai diagramme dense. Il ne doit PAS être rejeté — une page peut
    // être entièrement une grille. (Avant le retrait du rejet « cluster pleine-page » :
    // 0 région → le diagramme de la page 3 du Phildar disparaissait.)
    const pageArea = { 1: 561 * 808 }
    const grille = []
    for (let i = 0; i < 44; i++) grille.push({ page: 1, x0: 5, y0: 10 + i * 18, x1: 556, y1: 22 + i * 18 })
    const regions = clusterPathBoxes(grille, { pageArea, minPaths: 8 })
    expect(regions).toHaveLength(1)
    expect((regions[0].x1 - regions[0].x0) * (regions[0].y1 - regions[0].y0)).toBeGreaterThan(0.9 * pageArea[1])
  })
})

describe('clusterPathBoxes — dédup raster', () => {
  it('rejette une région recouvrant une image raster déjà extraite', () => {
    const boxes = Array.from({ length: 10 }, (_, i) => ({
      page: 1, x0: 100, y0: 100 + i, x1: 300, y1: 300 - i,
    }))
    const rasterBoxes = [{ page: 1, x0: 100, y0: 100, x1: 300, y1: 300 }]
    const out = clusterPathBoxes(boxes, {
      minPaths: 1, minW: 0, minH: 0, gap: 999, dedupIoU: 0.5, rasterBoxes,
    })
    expect(out).toHaveLength(0)
  })

  it('garde une région disjointe d\'une image raster', () => {
    const boxes = Array.from({ length: 10 }, (_, i) => ({
      page: 1, x0: 100, y0: 100 + i, x1: 300, y1: 300 - i,
    }))
    const rasterBoxes = [{ page: 1, x0: 400, y0: 400, x1: 500, y1: 500 }]
    const out = clusterPathBoxes(boxes, {
      minPaths: 1, minW: 0, minH: 0, gap: 999, dedupIoU: 0.5, rasterBoxes,
    })
    expect(out).toHaveLength(1)
  })
})

describe('findGutters', () => {
  it('coupe deux bandes séparées par une gouttière ≥ gapMin', () => {
    // 3 encrés, 5 vides (gouttière), 3 encrés
    const prof = [0, 5, 5, 5, 0, 0, 0, 0, 0, 5, 5, 5, 0]
    expect(findGutters(prof, { gapMin: 4, minLen: 1 })).toEqual([
      { start: 1, end: 3 }, { start: 9, end: 11 },
    ])
  })

  it('ne coupe pas une gouttière trop courte (< gapMin)', () => {
    const prof = [5, 5, 0, 0, 5, 5] // gouttière de 2
    expect(findGutters(prof, { gapMin: 4, minLen: 1 })).toEqual([{ start: 0, end: 5 }])
  })

  it('rejette un segment plus court que minLen', () => {
    const prof = [5, 0, 0, 0, 0, 5, 5, 5, 5, 5]
    // 1er segment longueur 1 (<3) rejeté ; 2e longueur 5 gardé
    expect(findGutters(prof, { gapMin: 3, minLen: 3 })).toEqual([{ start: 5, end: 9 }])
  })

  it('tolère du bruit dans la gouttière via inkFloor', () => {
    const prof = [5, 5, 1, 0, 1, 0, 5, 5] // gouttière avec bruit ≤1
    expect(findGutters(prof, { gapMin: 4, minLen: 1, inkFloor: 1 })).toEqual([
      { start: 0, end: 1 }, { start: 6, end: 7 },
    ])
  })
})

describe('computeInkProfile', () => {
  // image 6×6 : lignes 1-2 encrées (R=0), reste blanc (R=255)
  function img() {
    const w = 6, h = 6
    const d = new Uint8ClampedArray(w * h * 4).fill(255)
    for (let y = 1; y <= 2; y++) for (let x = 0; x < w; x++) {
      d[(y * w + x) * 4] = 0 // R sombre
    }
    return { d, w }
  }
  it('profil Y : lignes encrées ont une densité > 0', () => {
    const { d, w } = img()
    const prof = computeInkProfile(d, w, { x0: 0, y0: 0, x1: 6, y1: 6 }, 'y', { step: 1 })
    expect(prof.map((v) => v > 0)).toEqual([false, true, true, false, false, false])
  })
  it('profil X : toutes les colonnes touchées par les lignes encrées', () => {
    const { d, w } = img()
    const prof = computeInkProfile(d, w, { x0: 0, y0: 0, x1: 6, y1: 6 }, 'x', { step: 1 })
    expect(prof.every((v) => v === 2)).toBe(true) // 2 lignes encrées par colonne
  })

  // régression : avec step > 1, le profil X doit échantillonner l'axe TRANSVERSE (y),
  // pas l'axe primaire (x). Avant le fix, seules les colonnes multiples de step
  // recevaient une valeur (le reste restait à 0 issu du .fill(0)).
  it('profil X avec step > 1 : chaque colonne a une valeur (pas de trous de mauvais pas)', () => {
    const w = 8, h = 8
    const d = new Uint8ClampedArray(w * h * 4).fill(255)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      d[(y * w + x) * 4] = 0 // toutes les lignes encrées
    }
    const prof = computeInkProfile(d, w, { x0: 0, y0: 0, x1: w, y1: h }, 'x', { step: 2 })
    expect(prof).toHaveLength(w)
    expect(prof.every((v) => v > 0)).toBe(true)
    // échantillonnage y = 0,2,4,6 (step 2 sur 8 lignes) → 4 lignes comptées par colonne
    expect(prof[3]).toBe(4)
  })
})

describe('splitRegionGuarded', () => {
  // Fabrique un treillis dense dans un rectangle [x0,x1)×[y0,y1) d'un buffer w×h.
  function fillLattice(d, w, x0, y0, x1, y1) {
    for (let y = y0; y < y1; y += 4) for (let x = x0; x < x1; x++) d[(y * w + x) * 4] = 0
    for (let x = x0; x < x1; x += 4) for (let y = y0; y < y1; y++) d[(y * w + x) * 4] = 0
  }
  const OPTS = { step: 1, gapMin: 6, minLen: 8, inkThreshold: 200, lineCov: 0.4, minLines: 3 }

  it('sépare 2 treillis empilés (gouttière Y, deux côtés grilles) → 2 blocs-grille', () => {
    const w = 60, h = 100
    const d = new Uint8ClampedArray(w * h * 4).fill(255)
    fillLattice(d, w, 4, 4, 56, 40)   // grille haute
    fillLattice(d, w, 4, 60, 56, 96)  // grille basse (gouttière Y ~20px entre les deux)
    const blocks = splitRegionGuarded(d, w, { x0: 0, y0: 0, x1: 60, y1: 100 }, OPTS)
    expect(blocks).toHaveLength(2)
    expect(blocks.every((b) => b.grid)).toBe(true)
  })

  it('ne scinde PAS deux colonnes non-treillis (légende) → 1 bloc-référence', () => {
    const w = 100, h = 40
    const d = new Uint8ClampedArray(w * h * 4).fill(255)
    // 2 colonnes de « symboles » épars (pas de treillis), séparées par une gouttière X.
    for (const x0 of [6, 60]) for (const y of [8, 20, 32]) for (let x = x0; x < x0 + 12; x++) d[(y * w + x) * 4] = 0
    const blocks = splitRegionGuarded(d, w, { x0: 0, y0: 0, x1: 100, y1: 40 }, OPTS)
    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatchObject({ x0: 0, y0: 0, x1: 100, y1: 40, grid: false })
  })

  it('cas mixte [treillis | treillis | légende] : coupe grille|grille gardée, légende fusionnée avec sa grille voisine → 2 blocs', () => {
    const w = 60, h = 150
    const d = new Uint8ClampedArray(w * h * 4).fill(255)
    fillLattice(d, w, 4, 4, 56, 44)    // grille A (y 4-44)
    fillLattice(d, w, 4, 60, 56, 100)  // grille B (y 60-100), gouttière A|B ≈16px
    // légende = bande ÉTROITE (x 6-14) : NON-treillis (aucune ligne « pleine » en largeur → rowLines=0).
    for (let y = 116; y < 140; y++) for (let x = 6; x < 14; x++) d[(y * w + x) * 4] = 0
    const blocks = splitRegionGuarded(d, w, { x0: 0, y0: 0, x1: 60, y1: 150 }, OPTS)
    // A reste seule (frontière A|B = grille|grille, gardée) ; B absorbe la légende (frontière
    // B|légende = grille|non-grille, fusionnée) → 2 blocs, aucun pixel abandonné.
    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toMatchObject({ y0: 4, y1: 44, grid: true }) // grille A seule
    expect(blocks[1].y1).toBe(140)                                  // grille B étendue jusqu'à la légende
  })

  it('repli : région tout-encrée sans gouttière → 1 bloc = la région entière', () => {
    const w = 20, h = 20
    const d = new Uint8ClampedArray(w * h * 4).fill(0)
    const blocks = splitRegionGuarded(d, w, { x0: 0, y0: 0, x1: 20, y1: 20 }, { step: 1, gapMin: 4, minLen: 2, lineCov: 0.5, minLines: 2 })
    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatchObject({ x0: 0, y0: 0, x1: 20, y1: 20 })
  })

  it('légende ENTRE deux treillis [grille | non-grille | grille] : les grilles restent séparées → 2 blocs', () => {
    const w = 60, h = 150
    const d = new Uint8ClampedArray(w * h * 4).fill(255)
    fillLattice(d, w, 4, 4, 56, 44)      // grille A (y 4-44)
    for (let y = 60; y < 84; y++) for (let x = 6; x < 14; x++) d[(y * w + x) * 4] = 0 // légende étroite au milieu
    fillLattice(d, w, 4, 100, 56, 140)   // grille B (y 100-140)
    const blocks = splitRegionGuarded(d, w, { x0: 0, y0: 0, x1: 60, y1: 150 }, OPTS)
    expect(blocks).toHaveLength(2)
    expect(blocks[0].y1).toBe(84)   // A a absorbé la légende du milieu (greedy attache)
    expect(blocks[1]).toMatchObject({ y0: 100, y1: 140, grid: true }) // B reste séparée
  })
})

describe('isGridCell — treillis vs épars', () => {
  // 60×60 : lignes horizontales ET verticales tous les 6px → treillis dense.
  function lattice() {
    const w = 60, h = 60
    const d = new Uint8ClampedArray(w * h * 4).fill(255)
    const ink = (x, y) => { d[(y * w + x) * 4] = 0 }
    for (let y = 0; y < h; y += 6) for (let x = 0; x < w; x++) ink(x, y) // lignes horizontales
    for (let x = 0; x < w; x += 6) for (let y = 0; y < h; y++) ink(x, y) // lignes verticales
    return { d, w }
  }
  it('reconnaît un treillis régulier', () => {
    const { d, w } = lattice()
    expect(isGridCell(d, w, { x0: 0, y0: 0, x1: 60, y1: 60 }, { step: 1, lineCov: 0.5, minLines: 4 })).toBe(true)
  })
  it('rejette un bloc épars (quelques traits, pas de treillis)', () => {
    const w = 60, h = 60
    const d = new Uint8ClampedArray(w * h * 4).fill(255)
    // 3 petits traits horizontaux isolés (façon symboles de légende) : ni assez de lignes, ni de colonnes pleines.
    for (const y of [10, 30, 50]) for (let x = 4; x < 16; x++) d[(y * w + x) * 4] = 0
    expect(isGridCell(d, w, { x0: 0, y0: 0, x1: 60, y1: 60 }, { step: 1, lineCov: 0.5, minLines: 4 })).toBe(false)
  })
})

describe('clusterPathBoxes: petite région en mini-tableau', () => {
  // Mesure de la tâche 1 (Boot Socks) : région 130,7 x 34,4 pt, 56 tracés retenus sur 78. La grille est
  // faite de cases pleines et de filets de 0,5 pt posés CASE PAR CASE (17,5 x 0,5 ; 0,5 x 19,2 ; ...),
  // jamais d'un seul trait pleine largeur. Un « filet » est donc un niveau (y ou x) dont les segments
  // cumulent l'essentiel de la taille de la région.
  const X = [181.9, 199.4, 216.9, 239.3, 256.8, 309.6] // arêtes des 5 colonnes
  const Y = [292.5, 304.9, 324.5] // arêtes des 2 rangées
  const hSeg = (x0, x1, y) => ({ page: 1, x0, y0: y, x1, y1: y + 0.5 })
  const vSeg = (x, y0, y1) => ({ page: 1, x0: x, y0, x1: x + 0.5, y1 })
  const cells = Y.slice(0, -1).flatMap((y, r) => X.slice(0, -1).map((x, c) => ({ page: 1, x0: x, y0: y, x1: X[c + 1], y1: Y[r + 1] })))
  const hRules = (ys) => ys.flatMap((y) => X.slice(0, -1).map((x, c) => hSeg(x, X[c + 1], y)))
  const vRules = (xs) => xs.flatMap((x) => Y.slice(0, -1).map((y, r) => vSeg(x, y, Y[r + 1])))
  const miniTable = [...cells, ...hRules(Y), ...vRules(X)] // 37 tracés

  it('admet un mini-tableau plus petit que minW/minH, marqué small', () => {
    const regions = clusterPathBoxes(miniTable, {})
    expect(regions).toHaveLength(1)
    const r = regions[0]
    expect(r.small).toBe(true)
    expect(r.page).toBe(1)
    expect(r.x0).toBeCloseTo(181.9)
    expect(r.y0).toBeCloseTo(292.5)
    expect(r.x1).toBeCloseTo(310.1)
    expect(r.y1).toBeCloseTo(325)
    expect(r.hw).toBeUndefined() // les compteurs internes ne fuient pas
    expect(r.vh).toBeUndefined()
  })

  it('ne marque pas small une région qui passe déjà les seuils', () => {
    const regions = clusterPathBoxes([{ page: 1, x0: 0, y0: 0, x1: 200, y1: 100 }], { minPaths: 1 })
    expect(regions).toHaveLength(1)
    expect(regions[0].small).toBeUndefined()
  })

  it('rejette un filet de titre isolé', () => {
    expect(clusterPathBoxes([hSeg(181.9, 309.6, 324.5)], { minPaths: 1 })).toHaveLength(0)
  })

  it('rejette une région à un seul niveau de filets horizontaux', () => {
    expect(clusterPathBoxes([...hRules([Y[0]]), ...vRules(X)], { minPaths: 1 })).toHaveLength(0)
  })

  it('rejette un cadre sans filets verticaux internes', () => {
    expect(clusterPathBoxes([...hRules([Y[0], Y[2]]), ...vRules([X[0], X[5]])], { minPaths: 1 })).toHaveLength(0)
  })

  it('ne compte pas un niveau dont les segments sont trop courts (ruleSpan)', () => {
    const stubs = [hSeg(181.9, 191.9, Y[0]), hSeg(181.9, 191.9, Y[2])] // 10 pt sur ~128
    expect(clusterPathBoxes([...stubs, ...vRules(X)], { minPaths: 1 })).toHaveLength(0)
  })

  it('rejette une petite région trop peu dense (minPaths)', () => {
    expect(clusterPathBoxes(miniTable, { minPaths: 50 })).toHaveLength(0)
  })

  it('appelle onReject avec la raison de chaque rejet', () => {
    const reasons = []
    const onReject = (c, why) => reasons.push(why)
    clusterPathBoxes([{ page: 1, x0: 0, y0: 0, x1: 20, y1: 10 }], { minPaths: 1, onReject })
    clusterPathBoxes([...hRules([Y[0]]), ...vRules(X)], { minPaths: 1, onReject })
    clusterPathBoxes([{ page: 1, x0: 0, y0: 0, x1: 200, y1: 100 }], { minPaths: 5, onReject })
    expect(reasons).toEqual(['size', 'small-no-grid', 'density'])
  })
})

describe('mergeExtraRegions : zones de police de symboles', () => {
  const zone = { page: 1, x0: 100, y0: 100, x1: 200, y1: 200 }
  const cl = (o) => ({ page: 1, count: 5, ...o })

  it('un cluster entierement dans la zone reste, marque gridOnly (grille seule), apres la zone', () => {
    // 40 x 40 : 16 % de l'aire de la zone, la zone n'est donc pas elle-meme couverte par le cluster
    const c = cl({ x0: 120, y0: 120, x1: 160, y1: 160 })
    const out = mergeExtraRegions([c], [zone], 24)
    expect(out).toHaveLength(2)
    expect(out[0]).toMatchObject({ ...zone, small: true, symbolFont: true })
    expect(out[1]).toEqual({ ...c, gridOnly: true })
  })

  it('gridOnly : le cluster d\'origine n\'est pas modifie et compte dans le plafond des clusters', () => {
    const covered = cl({ x0: 120, y0: 120, x1: 160, y1: 160 })
    const other = cl({ page: 3, x0: 0, y0: 0, x1: 50, y1: 50 })
    const out = mergeExtraRegions([covered, other], [zone], 1)
    expect(out.filter((r) => !r.symbolFont)).toEqual([{ ...covered, gridOnly: true }])
    expect(covered.gridOnly).toBeUndefined()
  })

  it('un cluster couvert a 40 % est conserve tel quel (sans gridOnly)', () => {
    // 100 x 100, couvert sur 40 pt de large par la zone (x 100..200 contre x 160..260)
    const c = cl({ x0: 160, y0: 100, x1: 260, y1: 200 })
    const out = mergeExtraRegions([c], [zone], 24)
    expect(out).toHaveLength(2)
    expect(out[1]).toBe(c)
  })

  it('un cluster d\'une autre page est conserve', () => {
    const c = cl({ page: 2, x0: 110, y0: 110, x1: 190, y1: 190 })
    expect(mergeExtraRegions([c], [zone], 24)).toHaveLength(2)
  })

  it('un petit cluster 10 x 10 couvert a 60 % par la zone est marque gridOnly (aire du cluster, pas de la zone)', () => {
    const c = cl({ x0: 96, y0: 150, x1: 106, y1: 160 }) // 6 pt de large dans la zone
    const out = mergeExtraRegions([c], [zone], 24)
    expect(out).toHaveLength(2)
    expect(out[1]).toEqual({ ...c, gridOnly: true })
  })

  it('une zone contenue dans un grand cluster donne le seul cluster, sans la zone', () => {
    const c = cl({ x0: 0, y0: 0, x1: 316, y1: 316 }) // la zone 100 x 100 y tient entierement
    const out = mergeExtraRegions([c], [zone], 24)
    expect(out).toEqual([c])
    expect(out[0].small).toBeUndefined()
  })

  it('une zone contenue dans un grand cluster, max = 1 : le cluster reste, rien d\'autre', () => {
    const c = cl({ x0: 0, y0: 0, x1: 316, y1: 316 })
    expect(mergeExtraRegions([c], [zone], 1)).toEqual([c])
  })

  it('deux boites quasi identiques : le cluster est garde, pas la zone', () => {
    const c = cl({ x0: 101, y0: 101, x1: 199, y1: 199 })
    expect(mergeExtraRegions([c], [zone], 24)).toEqual([c])
  })

  it('une zone dans un cluster au-delà du plafond (index >= max) est gardée : seuls les clusters gardés avant le chantier comptent', () => {
    const filler = cl({ page: 2, x0: 0, y0: 0, x1: 50, y1: 50 }) // index 0, autre page
    const big = cl({ x0: 0, y0: 0, x1: 316, y1: 316 }) // index 1 : contient la zone, mais hors des max premiers
    const out = mergeExtraRegions([filler, big], [zone], 1)
    expect(out.filter((r) => r.symbolFont)).toEqual([{ ...zone, small: true, symbolFont: true }])
    expect(out.filter((r) => !r.symbolFont)).toEqual([filler])
  })

  it('25 zones sur 25 pages et 30 clusters ailleurs, max = 24 : 25 zones et 24 clusters', () => {
    const zones = Array.from({ length: 25 }, (_, i) => ({ page: i + 1, x0: 100, y0: 100, x1: 200, y1: 200 }))
    const cs = Array.from({ length: 30 }, (_, i) => cl({ page: 100 + i, x0: 0, y0: 0, x1: 50, y1: 50 }))
    const out = mergeExtraRegions(cs, zones, 24)
    expect(out.filter((r) => r.symbolFont)).toHaveLength(25)
    expect(out.filter((r) => !r.symbolFont)).toEqual(cs.slice(0, 24))
  })

  it('sans zone, renvoie les clusters tronques a max', () => {
    const cs = [0, 1, 2].map((i) => cl({ x0: i * 100, y0: 0, x1: i * 100 + 50, y1: 50 }))
    expect(mergeExtraRegions(cs, [], 2)).toEqual(cs.slice(0, 2))
  })
})
