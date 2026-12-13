import { describe, it, expect } from 'vitest'
import { findUncoveredZones } from '@/utils/pdf-import/uncovered-zones'

// Page de test : 400 x 600 px = 240 000 px². Seuils par défaut : 3 % = 7 200 px².
const W = 400
const H = 600

function blank() {
  return new Uint8Array(W * H)
}
// Rectangle plein d'encre.
function fill(ink, x, y, w, h) {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) ink[j * W + i] = 1
}
// Quadrillage (un pixel sur quatre en trait : densité d'encre ~44 %).
function grid(ink, x, y, w, h) {
  for (let j = y; j < y + h; j++)
    for (let i = x; i < x + w; i++) if (((i - x) % 4 === 0) || ((j - y) % 4 === 0)) ink[j * W + i] = 1
}
const run = (ink, extra = {}) => findUncoveredZones({ ink, width: W, height: H, ...extra })

describe('findUncoveredZones', () => {
  it('un quadrillage isolé donne une zone égale au quadrillage', () => {
    const ink = blank()
    grid(ink, 100, 200, 120, 90)
    const zones = run(ink, { maskBoxes: [] })
    expect(zones).toHaveLength(1)
    const z = zones[0]
    expect(z.x0).toBe(100)
    expect(z.y0).toBe(200)
    expect(z.x1).toBe(220)
    expect(z.y1).toBe(290)
    expect(z.areaRatio).toBeCloseTo((120 * 90) / (W * H), 5)
    // inkRatio mesuré sur l'encre ORIGINALE (~44 %), pas sur l'image dilatée (~100 %).
    expect(z.inkRatio).toBeGreaterThan(0.38)
    expect(z.inkRatio).toBeLessThan(0.5)
  })

  it('deux quadrillages distants de 8 px fusionnent en une zone', () => {
    const ink = blank()
    grid(ink, 50, 100, 120, 90)
    grid(ink, 178, 100, 120, 90)
    const zones = run(ink)
    expect(zones).toHaveLength(1)
    expect(zones[0].x0).toBe(50)
    expect(zones[0].x1).toBe(298)
  })

  it('deux quadrillages distants de 20 px restent deux zones', () => {
    const ink = blank()
    grid(ink, 50, 100, 120, 90)
    grid(ink, 190, 100, 120, 90)
    expect(run(ink)).toHaveLength(2)
  })

  it('quatre quadrillages éloignés : ne rend que les 3 plus grands, du plus grand au plus petit', () => {
    const ink = blank()
    grid(ink, 10, 10, 100, 80) // le plus petit, premier au balayage (8 000)
    grid(ink, 200, 10, 150, 100) // 15 000
    grid(ink, 10, 200, 180, 120) // 21 600
    grid(ink, 212, 300, 185, 130) // 24 050
    const zones = run(ink)
    expect(zones).toHaveLength(3)
    expect(zones.map((z) => [z.x0, z.y0])).toEqual([
      [212, 300],
      [10, 200],
      [200, 10],
    ])
  })

  it('maxZones est paramétrable', () => {
    const ink = blank()
    grid(ink, 10, 10, 100, 80)
    grid(ink, 200, 10, 150, 100)
    expect(run(ink, { options: { maxZones: 1 } })).toHaveLength(1)
  })

  it('le même quadrillage sous un maskBox qui le couvre ne donne rien', () => {
    const ink = blank()
    grid(ink, 100, 200, 120, 90)
    expect(run(ink, { maskBoxes: [{ x0: 95, y0: 195, x1: 225, y1: 295 }] })).toEqual([])
  })

  it('une tache de 20 x 20 px ne donne rien', () => {
    const ink = blank()
    fill(ink, 100, 100, 20, 20)
    expect(run(ink)).toEqual([])
  })

  it('une bande quadrillée de 30 x 400 px (côté < 40) ne donne rien', () => {
    const ink = blank()
    grid(ink, 100, 100, 30, 400)
    expect(run(ink)).toEqual([])
    // Témoin : sans la contrainte de côté, la boîte passerait les autres filtres.
    expect(run(ink, { options: { minSidePx: 10 } })).toHaveLength(1)
  })

  it('un quadrillage de 50 x 50 px (surface < 3 % de la page) ne donne rien', () => {
    const ink = blank()
    grid(ink, 100, 100, 50, 50)
    expect(run(ink)).toEqual([])
    // Témoin : sans la contrainte de surface, la boîte passerait les autres filtres.
    expect(run(ink, { options: { minAreaRatio: 0 } })).toHaveLength(1)
  })

  it('un maskBox à coordonnée infinie est ignoré (sans garde, il masquerait tout)', () => {
    const ink = blank()
    grid(ink, 100, 200, 120, 90)
    expect(run(ink, { maskBoxes: [{ x0: 0, y0: 0, x1: Infinity, y1: H }] })).toHaveLength(1)
  })

  it('une ligne de 300 x 2 px (soulignement) ne donne rien', () => {
    const ink = blank()
    fill(ink, 50, 300, 300, 2)
    expect(run(ink)).toEqual([])
  })

  it('un cadre de la page entière ne donne rien', () => {
    const ink = blank()
    fill(ink, 0, 0, W, 2)
    fill(ink, 0, H - 2, W, 2)
    fill(ink, 0, 0, 2, H)
    fill(ink, W - 2, 0, 2, H)
    expect(run(ink)).toEqual([])
  })

  it('un fond plein de page ne donne rien (areaRatio > maxAreaRatio)', () => {
    const ink = blank()
    fill(ink, 0, 0, W, H)
    expect(run(ink)).toEqual([])
  })

  it('quelques pixels épars sur 100 x 100 ne donnent rien (sous minInkRatio)', () => {
    const ink = blank()
    // 10 x 10 pixels, un tous les 11 px : fusionnés par la dilatation, boîte 100 x 100, ~1 % d'encre.
    for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) ink[(100 + j * 11) * W + (100 + i * 11)] = 1
    expect(run(ink)).toEqual([])
    // Témoin : sans le filtre de densité, la boîte passerait les autres filtres.
    expect(run(ink, { options: { minInkRatio: 0 } })).toHaveLength(1)
  })

  it('entrée vide ou maskBoxes absent : [] sans erreur', () => {
    expect(findUncoveredZones({ ink: new Uint8Array(0), width: 0, height: 0 })).toEqual([])
    expect(findUncoveredZones({})).toEqual([])
    expect(run(blank())).toEqual([])
    const ink = blank()
    grid(ink, 100, 200, 120, 90)
    expect(findUncoveredZones({ ink, width: W, height: H, maskBoxes: undefined })).toHaveLength(1)
  })

  it('ne modifie pas le tableau d\'entrée', () => {
    const ink = blank()
    grid(ink, 100, 200, 120, 90)
    const copy = ink.slice()
    run(ink, { maskBoxes: [{ x0: 0, y0: 0, x1: W, y1: H }] })
    expect(ink).toEqual(copy)
  })

  it('une boîte de masque hors page (à gauche / au-dessus) ne masque rien', () => {
    const ink = blank()
    grid(ink, 100, 200, 120, 90)
    expect(run(ink, { maskBoxes: [{ x0: -50, y0: -20, x1: -10, y1: 5 }] })).toHaveLength(1)
  })

  it('une boîte de masque inversée (x0 > x1, y0 > y1) masque quand même le quadrillage', () => {
    const ink = blank()
    grid(ink, 100, 200, 120, 90)
    expect(run(ink, { maskBoxes: [{ x0: 225, y0: 295, x1: 95, y1: 195 }] })).toEqual([])
  })

  it('options undefined ou NaN : valeurs par défaut conservées', () => {
    const ink = blank()
    grid(ink, 50, 100, 120, 90)
    grid(ink, 178, 100, 120, 90)
    expect(run(ink, { options: { mergeGapPx: undefined } })).toHaveLength(1)
    expect(run(ink, { options: { mergeGapPx: NaN } })).toHaveLength(1)
    const full = blank()
    fill(full, 0, 0, W, H)
    expect(run(full, { options: { maxAreaRatio: NaN } })).toEqual([])
    const sparse = blank()
    for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) sparse[(100 + j * 11) * W + (100 + i * 11)] = 1
    expect(run(sparse, { options: { minInkRatio: NaN } })).toEqual([])
    const four = blank()
    grid(four, 10, 10, 100, 80)
    grid(four, 200, 10, 150, 100)
    grid(four, 10, 200, 180, 120)
    grid(four, 212, 300, 185, 130)
    expect(run(four, { options: { maxZones: undefined } })).toHaveLength(3)
    expect(run(four, { options: { maxZones: -1 } })).toEqual([])
    expect(run(four, { options: { maxZones: Infinity } })).toHaveLength(4)
  })

  it('le masque efface surface ET lignes ET colonnes : deux quadrillages sur les mêmes lignes', () => {
    const ink = blank()
    grid(ink, 20, 100, 120, 90)
    grid(ink, 220, 100, 120, 90)
    const zones = run(ink, { maskBoxes: [{ x0: 0, y0: 90, x1: 160, y1: 200 }] })
    expect(zones).toHaveLength(1)
    expect(zones[0].x0).toBe(220)
  })

  it('le masque ne déborde pas : deux quadrillages dans les mêmes colonnes', () => {
    const ink = blank()
    grid(ink, 100, 20, 120, 90)
    grid(ink, 100, 300, 120, 90)
    const zones = run(ink, { maskBoxes: [{ x0: 90, y0: 0, x1: 230, y1: 150 }] })
    expect(zones).toHaveLength(1)
    expect(zones[0].y0).toBe(300)
  })

  it('ne modifie pas une entrée de type Buffer', () => {
    const ink = Buffer.alloc(W * H)
    grid(ink, 100, 200, 120, 90)
    const copy = Buffer.from(ink)
    run(ink, { maskBoxes: [{ x0: 0, y0: 0, x1: W, y1: H }] })
    expect(ink.equals(copy)).toBe(true)
  })

  it('longueur de tableau incohérente ou dimensions non entières : []', () => {
    const ink = blank()
    grid(ink, 100, 200, 120, 90)
    expect(findUncoveredZones({ ink, width: W, height: H - 1 })).toEqual([])
    expect(findUncoveredZones({ ink, width: W + 0.5, height: H })).toEqual([])
  })

  it('frontière de fusion avec les défauts : écart 12 fusionne, 13 non', () => {
    const a = blank()
    grid(a, 50, 100, 120, 90)
    grid(a, 182, 100, 120, 90)
    expect(run(a)).toHaveLength(1)
    const b = blank()
    grid(b, 50, 100, 120, 90)
    grid(b, 183, 100, 120, 90)
    expect(run(b)).toHaveLength(2)
  })
})
