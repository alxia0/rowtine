import { describe, it, expect } from 'vitest'
import { capClusters, REGION_MAX, REGION_HARD_MAX, TAIL_MIN_PATHS, mergeExtraRegions, clusterPathBoxes, reconcileFramedCharts, findGutters, computeInkProfile, splitRegionGuarded, isGridCell } from '@/utils/pdf-import/vector-regions'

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

describe('clusterPathBoxes — grille étroite encadrée (diagramme TORSADE d\'un petit gilet, p4)', () => {
  // Tracés mesurés sur la page d'un patron réel : diagramme de 80 x 178 pt (5 rangs, 3 colonnes de
  // câbles de 26,7 pt) et sa légende, soit une région de 112 x 251 pt. Plus étroite que minW (150),
  // elle passe par la voie « petite région ». Les filets horizontaux sont de vrais filets minces
  // (5 niveaux) ; seules DEUX verticales sont minces (le cadre), les autres colonnes sont des
  // rectangles de 26,7 pt de large : le compte « 3 verticales » de la voie petite région échoue.
  const B = (x0, y0, x1, y1) => ({ page: 1, x0, y0, x1, y1 })
  const H_RULES = [436.5, 476.9, 517.3, 557.7, 598.1].map((y) => B(364.9, y, 444.9, y))
  const V_RULES = [400.4, 444.9].map((x) => B(x, 436.5, x, 614.2))
  const REST = [
    B(364.8, 452.7, 444.9, 590.5), B(364.9, 444.6, 444.9, 468.8), B(364.9, 485.0, 444.9, 509.2),
    B(364.9, 525.4, 444.9, 549.6), B(364.9, 565.8, 444.9, 590.0), B(364.9, 606.2, 444.9, 614.2),
    B(409.3, 436.5, 436.0, 614.2), B(364.9, 436.5, 391.5, 614.2), B(364.9, 436.5, 444.9, 614.2),
    B(445.2, 549.3, 459.4, 581.6), B(454.5, 576.6, 458.6, 581.6), B(454.5, 549.3, 458.6, 554.3),
    B(361.3, 396.9, 388.0, 403.0), B(361.3, 410.3, 368.0, 416.3), B(361.3, 383.6, 388.0, 389.6),
    B(356.8, 380.1, 453.7, 419.8), B(356.6, 379.9, 468.2, 630.9),
  ]
  const PAGE = { pageArea: { 1: 595.276 * 841.89 } }

  it('garde le diagramme : 112 x 251 pt, 5 filets horizontaux et le cadre vertical, en région « small »', () => {
    const out = clusterPathBoxes([...H_RULES, ...V_RULES, ...REST], PAGE)
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ page: 1, small: true })
    expect(out[0].x1 - out[0].x0).toBeCloseTo(111.6, 1)
    expect(out[0].y1 - out[0].y0).toBeCloseTo(251, 1)
  })

  it('limite : 4 filets horizontaux et le cadre vertical suffisent', () => {
    expect(clusterPathBoxes([...H_RULES.slice(0, 4), ...V_RULES, ...REST], PAGE)).toHaveLength(1)
  })

  it('contraste : sans le cadre vertical (0 filet mince vertical), la région reste écartée', () => {
    expect(clusterPathBoxes([...H_RULES, ...REST], PAGE)).toHaveLength(0)
  })

  it('contraste : avec un seul filet vertical, la région reste écartée', () => {
    expect(clusterPathBoxes([...H_RULES, V_RULES[0], ...REST], PAGE)).toHaveLength(0)
  })

  it('contraste : les mêmes filets sur une région presque aussi haute que large (112 x 125 pt) restent écartés', () => {
    // Même structure, hauteurs divisées par deux : la voie « mini-tableau » (larges et bas) reste inchangée.
    const squash = (b) => ({ ...b, y0: 380 + (b.y0 - 380) * 0.5, y1: 380 + (b.y1 - 380) * 0.5 })
    expect(clusterPathBoxes([...H_RULES, ...V_RULES, ...REST].map(squash), PAGE)).toHaveLength(0)
  })

  it('contraste : avec 3 filets horizontaux seulement (cadre vertical présent), la région reste écartée', () => {
    expect(clusterPathBoxes([...H_RULES.slice(0, 3), ...V_RULES, ...REST], PAGE)).toHaveLength(0)
  })
})

describe('clusterPathBoxes — diagramme dessiné case par case (Knits-to-Wear p87)', () => {
  // Page 87 d'un patron réel : diagramme de 6 colonnes x 4 rangs et sa légende, région de 118 x 153 pt.
  // Chaque côté de case est un filet MINCE de 12,8 pt (aucune longue ligne) : les niveaux de filets ne
  // cumulent pas la moitié de la hauteur, le compte « 3 verticales » de la voie petite région échoue
  // (mesuré : 5 niveaux horizontaux, 2 verticaux). Les cases se touchent : c'est ce qui les distingue
  // d'une légende de symboles encadrés un par un (page 61 du même patron : mêmes filets de 13 pt).
  const B = (x0, y0, x1, y1) => ({ page: 1, x0, y0, x1, y1 })
  const XS = [115.65, 128.4, 141.16, 153.92, 166.67, 179.43, 192.18]
  const YS = [228.46, 215.32, 202.19, 188.34, 175.2] // du haut vers le bas, y vers le haut
  const JX = 0.17
  const JY = 0.18
  // Quatre filets par case [colonne, rang], chaque filet une seule fois, comme dans le fichier.
  function edges(cells, xs = XS, ys = YS, jx = JX, jy = JY) {
    const seen = new Set()
    const out = []
    const add = (key, box) => { if (!seen.has(key)) { seen.add(key); out.push(box) } }
    for (const [c, r] of cells) {
      // Écarts mesurés sur le fichier : le filet horizontal démarre 0,17 pt avant la verticale, les
      // verticales sont rentrées de 0,18 pt à chaque bout.
      add(`h${c},${r}`, B(xs[c] - jx, ys[r], xs[c + 1], ys[r]))
      add(`h${c},${r + 1}`, B(xs[c] - jx, ys[r + 1], xs[c + 1], ys[r + 1]))
      add(`v${c},${r}`, B(xs[c], ys[r + 1] + jy, xs[c], ys[r] - jy))
      add(`v${c + 1},${r}`, B(xs[c + 1], ys[r + 1] + jy, xs[c + 1], ys[r] - jy))
    }
    return out
  }
  const range = (n) => Array.from({ length: n }, (_, i) => i)
  const BLOCK = (cols, rows) => rows.flatMap((r) => cols.map((c) => [c, r]))
  // Trois rangs pleins de 6 cases ; le dernier rang n'a que ses deux cases de bord (la case « 2/2 LC »
  // du milieu est un seul bloc de 51 pt, plus large que cellMax : elle n'est pas une case).
  const REAL_CELLS = [...BLOCK(range(6), [0, 1, 2]), [0, 3], [5, 3]]
  // Légende mesurée : deux cases isolées, la case large « 2/2 LC » (51 pt), la case « motif répété ».
  const LEGEND = [
    B(115.46, 142.97, 128.57, 142.97), B(115.46, 130.21, 128.57, 130.21),
    B(115.64, 130.39, 115.64, 142.79), B(128.4, 130.39, 128.4, 142.79),
    B(115.46, 126.53, 128.57, 126.53), B(115.46, 113.77, 128.57, 113.77),
    B(115.64, 113.95, 115.64, 126.35), B(128.4, 113.95, 128.4, 126.35),
    B(115.46, 110.09, 128.4, 110.09), B(128.4, 110.09, 141.15, 110.09),
    B(141.15, 110.09, 153.91, 110.09), B(153.91, 110.09, 166.84, 110.09),
    B(115.46, 97.33, 128.4, 97.33), B(128.4, 97.33, 141.15, 97.33),
    B(141.15, 97.33, 153.91, 97.33), B(153.91, 97.33, 166.84, 97.33),
    B(115.64, 97.51, 115.64, 109.91), B(166.66, 97.51, 166.66, 109.91),
    B(115.28, 94.09, 128.18, 94.09), B(115.28, 82.75, 128.18, 82.75),
    B(115.78, 83.25, 115.78, 93.59), B(127.68, 83.25, 127.68, 93.59),
  ]
  // Fonds mesurés (cadres blancs de 118 x 79 pt et 70 x 71 pt), qui fixent la taille de la région.
  const PADS = [B(101.81, 156.84, 219.97, 235.98), B(108.43, 85.98, 178.35, 156.84)]
  const PAGE = { pageArea: { 1: 581.1 * 765.35 } }
  const run = (boxes) => clusterPathBoxes(boxes, PAGE)

  it('garde le diagramme : 118 x 153 pt, cases de 12,8 pt jointives, en région « small »', () => {
    const out = run([...edges(REAL_CELLS), ...LEGEND, ...PADS])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ page: 1, small: true })
    expect(out[0].x1 - out[0].x0).toBeCloseTo(118.2, 1)
    expect(out[0].y1 - out[0].y0).toBeCloseTo(153.2, 1)
  })

  it('limite : 12 cases jointives (4 colonnes x 3 rangs) suffisent', () => {
    expect(run([...edges(BLOCK(range(4), [0, 1, 2])), ...PADS])).toHaveLength(1)
  })

  it('contraste : 11 cases jointives ne suffisent pas', () => {
    const cells = BLOCK(range(4), [0, 1, 2]).slice(0, 11)
    expect(run([...edges(cells), ...PADS])).toHaveLength(0)
  })

  const BLOCK12 = () => BLOCK(range(4), [0, 1, 2])

  it('contraste : onze cases jointives et une douzième isolée (4 pt d\'écart) ne font pas 12', () => {
    const lone = [5, 1] // colonne 5 : la colonne 4 est vide, la case ne touche aucune autre
    expect(run([...edges([...BLOCK12().slice(0, 11), lone]), ...PADS])).toHaveLength(0)
  })

  it('contraste : 12 cases en escalier (voisines par un coin seulement) ne comptent pas', () => {
    // Un damier ne conviendrait pas : ses cases vides sont fermées par les filets des voisines et
    // forment un vrai quadrillage. L'escalier laisse les cases intermédiaires ouvertes.
    const xs = range(13).map((i) => 200 + i * 8)
    const ys = range(13).map((i) => 500 - i * 8)
    expect(run(edges(range(12).map((i) => [i, i]), xs, ys))).toHaveLength(0)
  })

  it('contraste : une colonne de 8 cases jointives et un escalier de 6 cases ne font pas 12 voisines à eux deux', () => {
    // La colonne n'a que des voisines à la verticale, l'escalier que des coins : aucune case n'a de
    // voisine à l'horizontale, la région reste écartée (un coin ne vaut pas un côté partagé).
    const xs = range(10).map((i) => 200 + i * 8)
    const ys = range(9).map((i) => 500 - i * 8)
    const cells = [...range(8).map((r) => [0, r]), ...range(6).map((i) => [3 + i, i])]
    expect(run(edges(cells, xs, ys))).toHaveLength(0)
  })

  it('contraste : sans la verticale de gauche du bloc, la colonne de gauche n\'est pas fermée', () => {
    expect(run([...edges(BLOCK12()).filter((b) => !(b.x0 === b.x1 && b.x0 === XS[0])), ...PADS])).toHaveLength(0)
  })

  it('contraste : sans la verticale de droite du bloc, la colonne de droite n\'est pas fermée', () => {
    expect(run([...edges(BLOCK12()).filter((b) => !(b.x0 === b.x1 && b.x0 === XS[4])), ...PADS])).toHaveLength(0)
  })

  it('contraste : les filets du haut décalés de 3 pt vers la droite ne ferment pas les cases du premier rang', () => {
    const shifted = edges(BLOCK12()).map((b) => (b.y0 === YS[0] && b.y1 === YS[0] ? { ...b, x0: b.x0 + 3, x1: b.x1 + 3 } : b))
    expect(run([...shifted, ...PADS])).toHaveLength(0)
  })

  it('contraste : le filet du haut d\'une case décalé de 1,5 pt (au-delà de 1,2 pt de tolérance) ne la ferme pas', () => {
    const shifted = edges(BLOCK12()).map((b) => (b.y0 === YS[0] && b.y1 === YS[0] && b.x1 === XS[3] ? { ...b, x0: b.x0 + 1.5, x1: b.x1 + 1.5 } : b))
    expect(run([...shifted, ...PADS])).toHaveLength(0)
  })

  it('contraste : les filets du haut raccourcis de 3 pt ne ferment pas les cases du premier rang', () => {
    const shorter = edges(BLOCK12()).map((b) => (b.y0 === YS[0] && b.y1 === YS[0] ? { ...b, x1: b.x1 - 3 } : b))
    expect(run([...shorter, ...PADS])).toHaveLength(0)
  })

  it('contraste : 11 cases dont la première est tracée deux fois (remplissage puis contour) ne font pas 12', () => {
    const cells = BLOCK(range(4), [0, 1, 2]).slice(0, 11)
    expect(run([...edges(cells), ...edges([cells[0]]), ...PADS])).toHaveLength(0)
  })

  it('contraste : la légende seule (cases isolées) reste écartée', () => {
    expect(run([...LEGEND, ...PADS])).toHaveLength(0)
  })

  // Colonne de 14 cases de 10 pt qui se touchent (140 pt de haut), région élargie par un fond de 70 pt.
  const unit = (n, vertical) => {
    const xs = range(vertical ? 2 : n + 1).map((i) => 200 + i * 10)
    const ys = range(vertical ? n + 1 : 2).map((i) => 500 - i * 10)
    const cells = range(n).map((i) => (vertical ? [0, i] : [i, 0]))
    return edges(cells, xs, ys)
  }
  it('contraste : 14 cases en colonne unique (voisines à la verticale seulement) restent écartées', () => {
    expect(run([...unit(14, true), B(200, 400, 270, 420)])).toHaveLength(0)
  })

  it('contraste : 14 cases en rangée unique (voisines à l\'horizontale seulement) restent écartées', () => {
    expect(run([...unit(14, false), B(200, 465, 340, 495)])).toHaveLength(0)
  })

  it('contraste : 14 cases carrées de 12 pt séparées de 4 pt (légende en colonne) restent écartées', () => {
    const boxes = range(14).flatMap((i) => edges([[0, 0]], [200, 212], [500 - i * 16, 500 - i * 16 - 12]))
    expect(run([...boxes, B(200, 300, 270, 330)])).toHaveLength(0)
  })

  it('contraste : des filets verticaux décalés de 3 pt ne ferment aucune case', () => {
    const shifted = edges(BLOCK(range(4), [0, 1, 2])).map((b) => (b.x0 === b.x1 ? { ...b, y0: b.y0 + 3, y1: b.y1 + 3 } : b))
    expect(run([...shifted, ...PADS])).toHaveLength(0)
  })

  it('contraste : des cases de 2,2 pt (grain de pointillé) ne comptent pas', () => {
    const xs = range(5).map((i) => 150 + i * 2.2)
    const ys = range(4).map((i) => 300 - i * 2.2)
    expect(run([...edges(BLOCK(range(4), [0, 1, 2]), xs, ys, 0, 0), B(100, 200, 180, 300)])).toHaveLength(0)
  })

  it('contraste : des cases de 41 pt (au-delà de 40) ne comptent pas', () => {
    const xs = range(4).map((i) => 100 + i * 41)
    const ys = range(5).map((i) => 600 - i * 41)
    expect(run([...edges(BLOCK(range(3), [0, 1, 2, 3]), xs, ys), B(100, 130, 223, 430)])).toHaveLength(0)
  })

  it('limite : des cases de 39,7 pt (39,87 avec l\'écart mesuré) comptent encore', () => {
    const xs = range(4).map((i) => 100 + i * 39.7)
    const ys = range(5).map((i) => 600 - i * 39.7)
    expect(run([...edges(BLOCK(range(3), [0, 1, 2, 3]), xs, ys), B(100, 130, 220, 440)])).toHaveLength(1)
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

describe('image de grille encadrée par un diagramme vectoriel', () => {
  // Tracés couvrant (x0,y0)-(x1,y1) : ici la grille et, à sa droite, les numéros de rang.
  const drawing = (x0, y0, x1, y1) => Array.from({ length: 10 }, (_, i) => ({ page: 1, x0, y0: y0 + i, x1, y1: y1 - i }))
  const grid = { page: 1, kind: 'grid', x0: 100, y0: 100, x1: 300, y1: 300 }
  const run = (boxes, rasterBoxes) => clusterPathBoxes(boxes, { minPaths: 1, minW: 0, minH: 0, gap: 999, rasterBoxes })

  it('garde la région qui contient la grille et la dépasse de plus de 36 pt', () => {
    expect(run(drawing(100, 100, 345, 300), [grid])).toEqual([expect.objectContaining({ x1: 345, frames: grid })])
  })
  it('reste un doublon : dépassement de 36 pt au plus', () => {
    expect(run(drawing(100, 100, 336, 300), [grid])).toHaveLength(0)
  })
  it('reste un doublon : l’image sort de la région de plus de 4 pt', () => {
    expect(run(drawing(105, 100, 345, 300), [grid])).toHaveLength(0)
  })
  it('reste un doublon : l’image n’est pas une grille', () => {
    expect(run(drawing(100, 100, 345, 300), [{ ...grid, kind: undefined }])).toHaveLength(0)
  })
  it('reste un doublon : deux images de grille dans le même cadre', () => {
    const second = { ...grid, x0: 302, x1: 342 }
    expect(run(drawing(100, 100, 345, 300), [grid, second])).toHaveLength(0)
  })

  // Sortie du rendu : x/y = coin haut gauche en points, w/h en px CSS (96/72).
  const image = { page: 1, kind: 'grid', src: 'image' }
  const box = { ...grid, image }
  const block = (kind, x, y, wPt, hPt, extra = {}) => ({ page: 1, kind, x, y, w: wPt * 96 / 72, h: hPt * 96 / 72, ...extra })
  const other = { page: 2, kind: 'grid', src: 'autre' }
  const elsewhere = block('reference', 50, 700, 80, 40)

  it('retire l’image quand un bloc grille de la région la contient, et garde tous les blocs', () => {
    const chart = block('grid', 100, 300, 245, 200, { frames: box })
    const legend = block('reference', 100, 90, 245, 40, { frames: box })
    const out = reconcileFramedCharts([image, other], [chart, legend, elsewhere])
    expect(out.images).toEqual([other])
    expect(out.regions.map((r) => r.kind)).toEqual(['grid', 'reference', 'reference'])
    expect(out.regions.some((r) => 'frames' in r)).toBe(false)
  })
  it('seul le bloc qui contient l’image prend sa hauteur d’ancrage', () => {
    const placed = { ...image, y: 300 }
    const framing = { ...grid, image: placed }
    const chart = block('grid', 100, 330, 245, 230, { frames: framing })
    const above = block('grid', 100, 600, 245, 40, { frames: framing })
    const out = reconcileFramedCharts([placed], [chart, above])
    expect(out.regions.map((r) => r.anchorY)).toEqual([300, undefined])
  })
  it('garde l’image et écarte la région quand aucun bloc n’est une grille', () => {
    const out = reconcileFramedCharts([image, other], [block('reference', 100, 300, 245, 200, { frames: box }), elsewhere])
    expect(out.images).toEqual([image, other])
    expect(out.regions).toEqual([elsewhere])
  })
  it('garde l’image quand le bloc grille n’en couvre qu’une partie', () => {
    const out = reconcileFramedCharts([image], [block('grid', 100, 300, 245, 90, { frames: box })])
    expect(out.images).toEqual([image])
    expect(out.regions).toEqual([])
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

// Plafond de régions : mesuré le 18/12/2026 sur Modèles tricot + Avec diagrammes (100 PDF), le
// sous-ensemble Modèles crochet et 330 PDF de corpus-web. Knits-to-Wear (208 pages) donne 39
// clusters, tous de vrais diagrammes (relus sur pages rendues) : le plafond de 24 en perdait 15,
// dont le diagramme B de la page 101. Seul autre dépassement mesuré : l'eBook Cozy Crochet (79
// clusters ; au-delà du 24e, que du bruit : bandeaux de titre et filets de pages de texte, 8 à 97
// tracés).
// Tables : [page, tracés] dans l'ordre de lecture ; la taille ne sert pas au filtre.
const KNITS_TO_WEAR = [
  [32, 1548], [32, 216], [33, 2076], [34, 2065], [35, 1548], [36, 1495], [36, 878], [37, 1091], [37, 798],
  [60, 2246], [61, 3522], [62, 1329], [63, 1016], [63, 85], [64, 2336], [65, 3704], [66, 2533], [67, 1087],
  [75, 931], [86, 1188], [87, 1742], [87, 51], [87, 89], [100, 1656],
  // au-delà de 24 :
  [101, 1515], [102, 673], [148, 1660], [149, 1848], [150, 2245], [151, 1676], [152, 2267], [153, 2746],
  [154, 2037], [155, 3179], [156, 3298], [157, 1208], [158, 1250], [192, 1763], [199, 120],
]
// Eléments au-delà du 24e de l'eBook Cozy Crochet (page, tracés) : tous du bruit.
const COZY_TAIL = [
  [26, 20], [28, 80], [29, 24], [30, 33], [31, 24], [32, 32], [33, 21], [34, 33], [35, 24], [36, 32],
  [37, 21], [38, 34], [39, 31], [40, 37], [41, 22], [42, 34], [43, 31], [44, 37], [45, 21], [46, 13],
  [47, 13], [49, 97], [50, 25], [50, 87], [51, 12], [51, 14], [52, 19], [52, 14], [53, 19], [53, 16],
  [54, 12], [54, 13], [55, 19], [55, 13], [56, 36], [57, 12], [57, 14], [58, 27], [59, 32], [60, 11],
  [60, 14], [61, 12], [61, 14], [62, 22], [63, 32], [64, 12], [66, 12], [66, 8], [67, 10], [68, 19],
  [69, 86], [70, 12], [70, 16], [71, 43], [72, 16],
]
const asClusters = (rows) => rows.map(([page, count]) => ({ page, count, x0: 0, y0: 0, x1: 300, y1: 300 }))

describe('capClusters : plafond de régions par priorité de densité au-delà du 24e', () => {
  it('constantes mesurées : 24, 48, 100', () => {
    expect([REGION_MAX, REGION_HARD_MAX, TAIL_MIN_PATHS]).toEqual([24, 48, 100])
  })

  it('Knits-to-Wear : les 39 clusters sont gardés, dans l\'ordre de lecture, p101 et p199 compris', () => {
    const cs = asClusters(KNITS_TO_WEAR)
    expect(cs).toHaveLength(39)
    const out = capClusters(cs)
    expect(out).toEqual(cs)
    expect(out.map((c) => c.page)).toContain(101)
    expect(out.map((c) => c.page)).toContain(199)
  })

  it('eBook Cozy Crochet : le bruit au-delà du 24e est écarté, les 24 premiers restent', () => {
    const head = Array.from({ length: 24 }, (_, i) => ({ page: i + 1, count: 12 + i, x0: 0, y0: 0, x1: 300, y1: 300 }))
    const cs = [...head, ...asClusters(COZY_TAIL)]
    expect(cs).toHaveLength(79)
    expect(capClusters(cs)).toEqual(head)
  })

  it('jusqu\'à 24 clusters : identité, même peu denses (aucun PDF de moins de 25 clusters ne change)', () => {
    const cs = Array.from({ length: 24 }, (_, i) => ({ page: i + 1, count: 8, x0: 0, y0: 0, x1: 300, y1: 300 }))
    expect(capClusters(cs)).toEqual(cs)
    expect(capClusters(cs.slice(0, 3))).toEqual(cs.slice(0, 3))
    expect(capClusters([])).toEqual([])
  })

  it('seuil de densité au-delà du 24e : 100 tracés gardé, 99 écarté', () => {
    const head = Array.from({ length: 24 }, (_, i) => ({ page: i + 1, count: 500, x0: 0, y0: 0, x1: 300, y1: 300 }))
    const tail = [{ page: 30, count: 99 }, { page: 31, count: 100 }, { page: 32, count: 101 }]
    const out = capClusters([...head, ...tail])
    expect(out.slice(24).map((c) => c.count)).toEqual([100, 101])
  })

  it('un cluster sans compte (count absent) n\'est pas gardé au-delà du 24e', () => {
    const head = Array.from({ length: 24 }, (_, i) => ({ page: i + 1, count: 500 }))
    expect(capClusters([...head, { page: 30 }])).toEqual(head)
  })

  it('borne dure : 60 clusters denses donnent les 48 premiers, dans l\'ordre', () => {
    const cs = Array.from({ length: 60 }, (_, i) => ({ page: i + 1, count: 500 }))
    const out = capClusters(cs)
    expect(out).toHaveLength(48)
    expect(out).toEqual(cs.slice(0, 48))
  })

  it('les clusters écartés entre deux gardés ne décalent pas l\'ordre de lecture', () => {
    const head = Array.from({ length: 24 }, (_, i) => ({ page: i + 1, count: 500 }))
    const out = capClusters([...head, { page: 40, count: 500 }, { page: 41, count: 5 }, { page: 42, count: 500 }])
    expect(out.slice(24).map((c) => c.page)).toEqual([40, 42])
  })

  it('les options remplacent les constantes', () => {
    const cs = Array.from({ length: 6 }, (_, i) => ({ page: i + 1, count: 50 }))
    expect(capClusters(cs, { max: 2, hardMax: 4, tailMinPaths: 50 })).toEqual(cs.slice(0, 4))
  })
})

describe('mergeExtraRegions avec le palier de capClusters', () => {
  const zone = { page: 100, x0: 100, y0: 100, x1: 200, y1: 200 }
  const head = Array.from({ length: 2 }, (_, i) => ({ page: i + 1, count: 500, x0: 0, y0: 0, x1: 50, y1: 50 }))

  it('sans capOpts : comportement d\'avant (aucun palier, même un cluster dense au-delà de max est écarté)', () => {
    const dense = { page: 5, count: 900, x0: 0, y0: 0, x1: 50, y1: 50 }
    expect(mergeExtraRegions([...head, dense], [], 2)).toEqual(head)
  })

  it('un cluster dense au-delà de max est gardé avec hardMax', () => {
    const dense = { page: 5, count: 900, x0: 0, y0: 0, x1: 50, y1: 50 }
    expect(mergeExtraRegions([...head, dense], [], 2, { hardMax: 4 })).toEqual([...head, dense])
  })

  it('la zone sous un cluster du palier reste gardée (seuls les max premiers clusters l\'écartent), le cluster, bien plus grand que la zone, passe gridOnly (pas de double image)', () => {
    const tailCluster = { page: 100, count: 900, x0: 0, y0: 0, x1: 316, y1: 316 }
    const out = mergeExtraRegions([...head, tailCluster], [zone], 2, { hardMax: 4 })
    expect(out.filter((r) => r.symbolFont)).toEqual([{ ...zone, small: true, symbolFont: true }])
    expect(out.filter((r) => !r.symbolFont)).toEqual([...head, { ...tailCluster, gridOnly: true }])
  })

  it('un cluster du palier qui ne touche pas la zone reste tel quel', () => {
    const ailleurs = { page: 101, count: 900, x0: 0, y0: 0, x1: 316, y1: 316 }
    const out = mergeExtraRegions([...head, ailleurs], [zone], 2, { hardMax: 4 })
    expect(out.filter((r) => !r.symbolFont)).toEqual([...head, ailleurs])
  })
})

describe('mergeExtraRegions : cluster du palier couvert par une zone', () => {
  it('un cluster dense au-delà de max, couvert à plus de 50 % par une zone, passe gridOnly', () => {
    const zone = { page: 100, x0: 0, y0: 0, x1: 200, y1: 200 }
    const head = Array.from({ length: 2 }, (_, i) => ({ page: i + 1, count: 500, x0: 0, y0: 0, x1: 50, y1: 50 }))
    const tailCluster = { page: 100, count: 900, x0: 10, y0: 10, x1: 150, y1: 150 }
    const out = mergeExtraRegions([...head, tailCluster], [zone], 2, { hardMax: 4 })
    expect(out.filter((r) => !r.symbolFont)).toEqual([...head, { ...tailCluster, gridOnly: true }])
  })
})

describe('mergeExtraRegions : les régions qui encadrent une image ne prennent la place de personne', () => {
  // Elles peuvent être écartées après le rendu (reconcileFramedCharts) : rien ne doit en dépendre.
  const cl = (o) => ({ page: 1, count: 5, x0: 0, y0: 0, x1: 50, y1: 50, ...o })
  const frames = { page: 1 }

  it('une zone de police de symboles couverte par l’une d’elles est gardée', () => {
    const zone = { page: 1, x0: 100, y0: 100, x1: 200, y1: 200 }
    const framing = cl({ x0: 90, y0: 90, x1: 260, y1: 210, frames })
    const out = mergeExtraRegions([framing], [zone], 24)
    expect(out.filter((r) => r.symbolFont)).toHaveLength(1)
    expect(out.filter((r) => r.frames)).toEqual([{ ...framing, gridOnly: true }])
  })

  it('elle ne pousse pas un regroupement au-delà du plafond, et l’ordre de lecture reste', () => {
    const framing = cl({ page: 1, frames })
    const a = cl({ page: 2 })
    const b = cl({ page: 3 })
    expect(mergeExtraRegions([framing, a, b], [], 2)).toEqual([framing, a, b])
  })
})
