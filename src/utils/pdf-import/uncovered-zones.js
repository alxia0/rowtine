// Détection pure (sans DOM, sans pdfjs) des zones d'encre qu'aucune reprise de l'import
// ne couvre : tableaux, diagrammes, grilles que le moteur a laissés de côté.
// Entrée : une image binaire (1 = pixel d'encre). L'appelant efface d'avance, via
// `maskBoxes`, tout ce qui est déjà repris (texte dilaté, régions, images, couverture).
// Sortie : des boîtes en pixels, origine HAUT-gauche (conversion en points PDF à la charge
// de l'appelant).

// Tous les seuils en PIXELS de l'image fournie : l'appelant met à l'échelle les seuils de la
// spec exprimés en points PDF (40 pt de côté, 8 pt de fusion) selon son échelle de rendu.
export const DEFAULT_OPTIONS = Object.freeze({
  minSidePx: 40, // côté minimal de la boîte (le plus petit des deux)
  minAreaRatio: 0.03, // part minimale de la page
  maxAreaRatio: 0.7, // part maximale de la page (cadre, fond plein)
  minInkRatio: 0.04, // part minimale de pixels d'encre dans la boîte
  mergeGapPx: 12, // deux taches distantes d'au plus cela fusionnent
  maxZones: 3, // on ne garde que les plus grandes
})

// Dilatation carrée de rayon r (fenêtre glissante séparable : une passe par axe).
function dilate(src, width, height, r) {
  if (r <= 0) return src.slice()
  const tmp = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    const row = y * width
    let count = 0
    // count = nombre de pixels d'encre dans [x - r, x + r]
    for (let x = 0; x <= Math.min(r - 1, width - 1); x++) count += src[row + x]
    for (let x = 0; x < width; x++) {
      const add = x + r
      if (add < width) count += src[row + add]
      const del = x - r - 1
      if (del >= 0) count -= src[row + del]
      tmp[row + x] = count > 0 ? 1 : 0
    }
  }
  const out = new Uint8Array(width * height)
  for (let x = 0; x < width; x++) {
    let count = 0
    for (let y = 0; y <= Math.min(r - 1, height - 1); y++) count += tmp[y * width + x]
    for (let y = 0; y < height; y++) {
      const add = y + r
      if (add < height) count += tmp[add * width + x]
      const del = y - r - 1
      if (del >= 0) count -= tmp[del * width + x]
      out[y * width + x] = count > 0 ? 1 : 0
    }
  }
  return out
}

export function findUncoveredZones({ ink, width, height, maskBoxes, options } = {}) {
  if (!ink || !Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) return []
  if (ink.length !== width * height) return []
  // Seules les valeurs numériques finies écrasent les défauts (undefined, NaN ignorés) ;
  // maxZones peut aussi valoir Infinity, et est borné à >= 0.
  const opt = { ...DEFAULT_OPTIONS }
  for (const k of Object.keys(DEFAULT_OPTIONS)) {
    const v = options ? options[k] : undefined
    if (typeof v === 'number' && (Number.isFinite(v) || (k === 'maxZones' && v === Infinity))) opt[k] = v
  }
  opt.maxZones = Math.max(0, Math.floor(opt.maxZones))

  // 1. Copie, puis effacement des zones déjà reprises.
  // Copie vraie (slice d'un Buffer Node rend une vue : le masquage modifierait l'entrée).
  const masked = new Uint8Array(width * height)
  masked.set(ink.subarray(0, width * height))
  for (const b of maskBoxes || []) {
    // Boîte aux coordonnées non finies : ignorée.
    if (!b || ![b.x0, b.y0, b.x1, b.y1].every(Number.isFinite)) continue
    // Normalisation par axe (boîtes inversées), bornage à la page, boîte vide ignorée.
    const x0 = Math.max(0, Math.floor(Math.min(b.x0, b.x1)))
    const y0 = Math.max(0, Math.floor(Math.min(b.y0, b.y1)))
    const x1 = Math.min(width, Math.ceil(Math.max(b.x0, b.x1)))
    const y1 = Math.min(height, Math.ceil(Math.max(b.y0, b.y1)))
    if (x1 <= x0 || y1 <= y0) continue
    for (let y = y0; y < y1; y++) masked.fill(0, y * width + x0, y * width + x1)
  }

  // 2. Fusion des taches proches : dilatation de la moitié de la distance de fusion.
  // Un mergeGapPx impair est arrondi au pair supérieur (rayon = ceil(gap / 2)).
  const merged = dilate(masked, width, height, Math.ceil(opt.mergeGapPx / 2))

  // 3. Composantes connexes (4-voisins) de l'image fusionnée. Les pixels visités sont
  // marqués 2 directement dans `merged` (tampon propre au module) : pas de tableau d'étiquettes.
  const boxes = [] // par composante : boîte et compte de l'encre ORIGINALE (après masque)
  // Chaque pixel est empilé au plus une fois (marqué à l'empilement) : n suffit.
  const stack = new Int32Array(width * height)
  let sp = 0
  const visit = (q) => {
    if (merged[q] === 1) {
      merged[q] = 2
      stack[sp++] = q
    }
  }
  for (let start = 0; start < merged.length; start++) {
    if (merged[start] !== 1) continue
    const box = { x0: width, y0: height, x1: -1, y1: -1, ink: 0 }
    boxes.push(box)
    merged[start] = 2
    stack[sp++] = start
    while (sp > 0) {
      const p = stack[--sp]
      const x = p % width
      const y = (p - x) / width
      if (masked[p]) {
        // Boîte serrée sur l'encre d'origine (pas sur l'halo de la dilatation).
        if (x < box.x0) box.x0 = x
        if (y < box.y0) box.y0 = y
        if (x + 1 > box.x1) box.x1 = x + 1
        if (y + 1 > box.y1) box.y1 = y + 1
        box.ink++
      }
      if (x > 0) visit(p - 1)
      if (x < width - 1) visit(p + 1)
      if (y > 0) visit(p - width)
      if (y < height - 1) visit(p + width)
    }
  }

  // 4. Filtres, dans l'ordre : côté, part de page min, part de page max, densité d'encre.
  const pageArea = width * height
  const zones = []
  for (const b of boxes) {
    const w = b.x1 - b.x0
    const h = b.y1 - b.y0
    const area = w * h
    if (Math.min(w, h) < opt.minSidePx) continue
    const areaRatio = area / pageArea
    if (areaRatio < opt.minAreaRatio) continue
    if (areaRatio > opt.maxAreaRatio) continue
    const inkRatio = b.ink / area
    if (inkRatio < opt.minInkRatio) continue
    zones.push({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, inkRatio, areaRatio })
  }

  // 5. Les plus grandes d'abord, limitées à maxZones.
  zones.sort((a, b) => b.areaRatio - a.areaRatio)
  return zones.slice(0, opt.maxZones)
}
