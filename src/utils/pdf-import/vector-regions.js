// Cœur PUR : regroupe les boîtes de tracés vectoriels (minMax transformés) en régions
// de diagramme. Aucune dépendance pdfjs/DOM. Coordonnées en points PDF, y vers le haut.

const DEFAULTS = {
  gap: 24, minW: 150, minH: 40, minPaths: 8, dedupIoU: 0.5, fullPageRatio: 0.9, dust: 2,
  // Petite région (mini-tableau de symboles, ex. Boot Socks ~130 x 35 pt) : plus petite que
  // minW/minH mais avec la structure d'un tableau. `thin` : épaisseur max d'un filet ;
  // `ruleSpan` : part de la taille de la région qu'un filet doit traverser.
  smallMinW: 60, smallMinH: 20, smallHRules: 2, smallVRules: 3, thin: 2, ruleSpan: 0.5,
  // Grille étroite et haute encadrée (diagramme de câbles de 80 pt de large, légende comprise 112 x
  // 251 pt) : seules ses deux verticales de cadre sont des filets minces (les colonnes sont des
  // rectangles), mais ses filets horizontaux sont nombreux. Au moins `frameHRules` niveaux
  // horizontaux ET `frameVRules` verticaux suffisent, à la place du compte smallVRules, pour une
  // région au moins `frameAspect` fois plus haute que large. La condition de forme garde la voie
  // « mini-tableau » (larges et bas) telle quelle : une région aussi large que haute, aux mêmes
  // filets, resterait écartée comme avant.
  frameHRules: 4, frameVRules: 2, frameAspect: 2,
  // Diagramme dessiné case par case (Knits-to-Wear p87 : 118 x 153 pt, cases de 12,8 pt dont chaque
  // côté est un filet mince de la longueur de la case) : les filets sont trop courts pour compter
  // comme niveaux (smallVRules), mais ils referment des cases carrées et ces cases se touchent.
  // Une case = quatre filets minces qui la ferment, côté entre `cellMin` et `cellMax` pt. Deux cases
  // se touchent quand elles partagent un côté. La région est gardée si au moins `tileCells` cases
  // en touchent une autre, avec des voisines à l'horizontale ET à la verticale. Des cases isolées
  // (légende de symboles encadrés un par un) ou une seule rangée ne suffisent pas.
  // `tileTol` : tolérance (pt) sur l'alignement des filets et des côtés partagés.
  cellMin: 2.5, cellMax: 40, tileTol: 1.2, tileCells: 12,
}

// Calcule l'intersection sur l'union (IoU) entre deux boîtes.
function iou(a, b) {
  const ix = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0))
  const iy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))
  const inter = ix * iy
  if (inter <= 0) return 0
  const ua = (a.x1 - a.x0) * (a.y1 - a.y0) + (b.x1 - b.x0) * (b.y1 - b.y0) - inter
  return ua > 0 ? inter / ua : 0
}

// Diagramme dessiné autour d'une image de grille : la région vectorielle contient l'image (à `tol`
// près) et la dépasse de plus de `over` d'un côté au moins (numéros de rang, légende, pictogrammes).
const FRAME_TOL = 4
const FRAME_OVER = 36
const contains = (a, b, tol) => a.x0 - b.x0 <= tol && a.y0 - b.y0 <= tol && b.x1 - a.x1 <= tol && b.y1 - a.y1 <= tol
const centerIn = (a, b) => {
  const x = (b.x0 + b.x1) / 2
  const y = (b.y0 + b.y1) / 2
  return x >= a.x0 && x <= a.x1 && y >= a.y0 && y <= a.y1
}

// L'image que la région encadre, ou null : la région est alors un doublon de l'image, comme avant.
// Une seule image en cause, classée grille ; deux images de grille dans le même cadre : null, la
// région ne pourrait en remplacer qu'une.
function framedRaster(region, rasters, dups) {
  const [box] = dups
  if (dups.length !== 1 || box.kind !== 'grid' || !contains(region, box, FRAME_TOL)) return null
  if (Math.max(box.x0 - region.x0, region.x1 - box.x1, box.y0 - region.y0, region.y1 - box.y1) <= FRAME_OVER) return null
  return rasters.filter((r) => r.kind === 'grid' && centerIn(region, r)).length === 1 ? box : null
}

// Après le rendu : une région encadrante ne remplace l'image que si l'un de ses blocs est une grille
// qui la contient toute. Sinon tous ses blocs sont écartés et l'image reste, comme avant : jamais
// deux fois le même diagramme, jamais aucun. `boxes.frames` désigne la boîte passée en `rasterBoxes`,
// qui porte son image dans `image`. Blocs en points (y = bord haut), w/h en px CSS.
export function reconcileFramedCharts(images, regions) {
  const px = 72 / 96
  const covers = (r, box) => r.kind === 'grid' && r.page === box.page &&
    contains({ x0: r.x, y0: r.y - r.h * px, x1: r.x + r.w * px, y1: r.y }, box, FRAME_TOL)
  const replaced = new Set(regions.filter((r) => r.frames && covers(r, r.frames)).map((r) => r.frames))
  const dropped = new Set([...replaced].map((box) => box.image))
  return {
    images: images.filter((im) => !dropped.has(im)),
    regions: regions.filter((r) => !r.frames || replaced.has(r.frames)).map((r) => {
      if (!r.frames) return r
      const { frames, ...rest } = r
      // La grille qui contient l'image se range là où elle était : la région, elle, commence plus haut
      // (titre, légende) et passerait devant le titre qui les précède. `framedBy` : l'image à
      // remettre si la grille ne trouve aucune section.
      const block = { ...rest, framedBy: frames.image }
      return covers(r, frames) ? { ...block, anchorY: Math.min(rest.y, frames.image.y) } : block
    }),
  }
}

// Deux boîtes sont « proches » si elles se chevauchent ou sont distantes de < gap sur les
// deux axes (marge de gap ajoutée autour de chaque boîte).
function near(a, b, gap) {
  return (
    a.x0 - gap <= b.x1 && b.x0 - gap <= a.x1 &&
    a.y0 - gap <= b.y1 && b.y0 - gap <= a.y1
  )
}

function union(a, b) {
  return {
    page: a.page,
    x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0),
    x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1),
    count: (a.count || 1) + (b.count || 1),
    hw: [...(a.hw || []), ...(b.hw || [])], // filets horizontaux : { pos: y, len: largeur }
    vh: [...(a.vh || []), ...(b.vh || [])], // filets verticaux : { pos: x, len: hauteur }
  }
}

// Nombre de niveaux (y des filets horizontaux, x des verticaux) dont les segments cumulent au moins
// `span`. Les niveaux voisins (tol, en pt) fusionnent : un filet tracé case par case compte pour un.
function countRuleLevels(rules, span, tol = 1.5) {
  const levels = []
  for (const r of [...(rules || [])].sort((a, b) => a.pos - b.pos)) {
    const last = levels[levels.length - 1]
    if (last && r.pos - last.pos <= tol) last.len += r.len
    else levels.push({ pos: r.pos, len: r.len })
  }
  return levels.filter((l) => l.len >= span).length
}

// Cases fermées par quatre filets minces (côtés entre cellMin et cellMax). `hw` : { pos: y, len, from: x0 },
// `vh` : { pos: x, len, from: y0 }. Chaque filet est cherché par seau d'un point de large : le coût
// reste proche du linéaire même pour une région de plusieurs centaines de filets.
function closedCells(hw, vh, o) {
  const tol = o.tileTol
  const inRange = (l) => l >= o.cellMin && l <= o.cellMax
  const bucket = (m, key, v) => { const k = Math.round(key); if (!m.has(k)) m.set(k, []); m.get(k).push(v) }
  const near = (m, key) => [-1, 0, 1].flatMap((d) => m.get(Math.round(key) + d) || [])
  const hs = (hw || []).filter((r) => inRange(r.len))
  const vs = (vh || []).filter((r) => inRange(r.len))
  const hByX = new Map()
  for (const r of hs) bucket(hByX, r.from, r)
  const vByX = new Map()
  for (const r of vs) bucket(vByX, r.pos, r)
  const spans = (v, x, y0, y1) => Math.abs(v.pos - x) <= tol && Math.abs(v.from - y0) <= tol && Math.abs(v.from + v.len - y1) <= tol
  const cells = []
  for (const a of hs) {
    for (const b of near(hByX, a.from)) {
      if (Math.abs(b.from - a.from) > tol || Math.abs(b.len - a.len) > tol) continue
      const x0 = a.from
      const x1 = a.from + a.len
      if (!near(vByX, x0).some((v) => spans(v, x0, a.pos, b.pos))) continue
      if (!near(vByX, x1).some((v) => spans(v, x1, a.pos, b.pos))) continue
      if (cells.some((c) => Math.abs(c.x0 - x0) <= tol && Math.abs(c.y0 - a.pos) <= tol && Math.abs(c.x1 - x1) <= tol && Math.abs(c.y1 - b.pos) <= tol)) continue
      cells.push({ x0, y0: a.pos, x1, y1: b.pos })
    }
  }
  return cells
}

// Vrai si assez de cases fermées en touchent une autre (côté partagé), avec des voisines sur les
// deux axes. Voir `tileCells` dans DEFAULTS.
function isTiled(hw, vh, o) {
  const cells = closedCells(hw, vh, o)
  const tol = o.tileTol
  const touching = new Set()
  let horizontal = false
  let vertical = false
  for (let i = 0; i < cells.length; i++) {
    for (let j = i + 1; j < cells.length; j++) {
      const a = cells[i]
      const b = cells[j]
      const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)
      const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)
      const side = (Math.abs(a.x1 - b.x0) <= tol || Math.abs(b.x1 - a.x0) <= tol) && oy > 0.5 * Math.min(a.y1 - a.y0, b.y1 - b.y0)
      const stack = (Math.abs(a.y1 - b.y0) <= tol || Math.abs(b.y1 - a.y0) <= tol) && ox > 0.5 * Math.min(a.x1 - a.x0, b.x1 - b.x0)
      if (!side && !stack) continue
      touching.add(i); touching.add(j)
      if (side) horizontal = true
      if (stack) vertical = true
    }
  }
  return touching.size >= o.tileCells && horizontal && vertical
}

// Vrai si plus de la moitié de l'aire de `a` tombe dans l'une des boîtes `others` de la même page.
function coveredByAny(a, others) {
  const area = (a.x1 - a.x0) * (a.y1 - a.y0)
  if (!(area > 0)) return false
  return others.some((b) => {
    if (b.page !== a.page) return false
    const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)
    const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)
    return w > 0 && h > 0 && (w * h) / area > 0.5
  })
}

// Plafond de régions rastérisées (perf mobile). Mesuré le 18/12/2026 sur 100 PDF de Modèles tricot et
// Avec diagrammes, Modèles crochet et 330 PDF de corpus-web : un seul livre dépasse 24 clusters avec
// de vrais diagrammes (Knits-to-Wear, 39), l'autre dépassement (eBook Cozy Crochet, 79) n'a que du
// bruit au-delà du 24e (8 à 97 tracés). D'où deux paliers : les 24 premiers clusters en ordre de
// lecture sont gardés quoi qu'il arrive (aucun PDF de 24 clusters ou moins ne change), puis les
// clusters suivants ne sont gardés que s'ils ont au moins TAIL_MIN_PATHS tracés (ceux de
// Knits-to-Wear en ont au moins 120), sans dépasser REGION_HARD_MAX au total.
// Limite : un petit cluster n'est pas forcément du bruit (Knits-to-Wear p87 a de vrais petits
// diagrammes de 51 et 89 tracés, gardés parce qu'ils sont parmi les 24 premiers) ; au-delà du 24e,
// un diagramme aussi petit serait écarté.
export const REGION_MAX = 24
export const REGION_HARD_MAX = 48
export const TAIL_MIN_PATHS = 100

// Applique le plafond à des clusters en ordre de lecture ; l'ordre est conservé à la sortie.
export function capClusters(clustered, { max = REGION_MAX, hardMax = REGION_HARD_MAX, tailMinPaths = TAIL_MIN_PATHS } = {}) {
  const head = clustered.slice(0, max)
  const tail = clustered.slice(max).filter((c) => (c.count || 0) >= tailMinPaths)
  return [...head, ...tail].slice(0, hardMax)
}

// Fusionne les zones de police de symboles (points PDF, y vers le haut) avec les régions
// regroupées par clusterPathBoxes. Le plafond `max` ne vaut que pour les clusters : les zones
// sont toutes gardées (leur nombre est borné par les pages lues, et en couper une perdrait son
// diagramme). Recouvrement dans les deux sens, toujours mesuré sur l'aire propre de la boîte :
// une zone couverte à plus de 50 % par l'un des `max` premiers clusters (ceux gardés avant le
// chantier des zones) est écartée, le cluster garde son rôle ; un cluster couvert à plus de 50 %
// par une zone gardée reste, marqué `gridOnly` : le rendu n'en émet que les blocs classés grille
// (une grille suivable coexiste avec l'image de la zone, sans doublon d'image fixe). De même pour un
// cluster du palier qui couvre à plus de 50 % une zone, même petite devant lui. Il compte
// dans le plafond. `capOpts.hardMax` (défaut : `max`, soit aucun palier supplémentaire) ouvre le
// palier de capClusters au-delà du `max`-ième cluster.
// Recouvrement mesuré boîte par boîte, sans union : la fusion suppose au plus une zone de
// symboles par page (splitSymbolFont rend une seule boîte par page).
export function mergeExtraRegions(clustered, extra, max, capOpts = {}) {
  // Une région qui encadre une image (`frames`) peut être écartée après le rendu : elle n'écarte
  // aucune zone et ne compte pas dans le plafond.
  const counted = clustered.filter((c) => !c.frames)
  const kept0 = counted.slice(0, max)
  const zones = (extra || [])
    .filter((z) => !coveredByAny(z, kept0))
    .map((z) => ({ ...z, small: true, symbolFont: true }))
  // Second sens (`coveredByAny(z, [c])`) : un cluster du palier de queue englobe une zone gardée.
  // Les zones sous les `max` premiers clusters sont déjà écartées, ce test ne les concerne pas.
  const marked = clustered.map((c) => (coveredByAny(c, zones) || zones.some((z) => coveredByAny(z, [c])) ? { ...c, gridOnly: true } : c))
  const capped = new Set(capClusters(marked.filter((c) => !c.frames), { max, hardMax: max, ...capOpts }))
  const clustersKept = marked.filter((c) => c.frames || capped.has(c))
  return [...zones, ...clustersKept]
}

export function clusterPathBoxes(boxes, opts = {}) {
  const o = { ...DEFAULTS, ...opts }
  const byPage = new Map()
  for (const b of boxes || []) {
    const w = b.x1 - b.x0
    const h = b.y1 - b.y0
    // Pré-filtre PAR TRACÉ, AVANT le regroupement (fidèle à extract_images.py du banc).
    // Sans ça, un grand tracé de fond/cadre de gabarit se retrouve « proche » de tous les
    // autres tracés et les agglomère en un seul cluster pleine-page, ensuite rejeté par le
    // filtre pleine-page du cluster → 0 région sur un patron réel dense (bug Phildar device).
    if (w < o.dust && h < o.dust) continue // poussière
    const pa = (o.pageArea && o.pageArea[b.page]) || 0
    if (pa > 0 && w * h > o.fullPageRatio * pa) continue // tracé pleine-page (fond/cadre)
    if (!byPage.has(b.page)) byPage.set(b.page, [])
    const hw = h <= o.thin && w > o.thin ? [{ pos: b.y0, len: w, from: b.x0 }] : []
    const vh = w <= o.thin && h > o.thin ? [{ pos: b.x0, len: h, from: b.y0 }] : []
    byPage.get(b.page).push({ ...b, count: 1, hw, vh })
  }
  const regions = []
  for (const [, pageBoxes] of byPage) {
    const clusters = []
    for (const box of pageBoxes) {
      let merged = box
      // Fusion transitive : on absorbe tout cluster proche du courant, en boucle.
      let changed = true
      while (changed) {
        changed = false
        for (let i = clusters.length - 1; i >= 0; i--) {
          if (near(merged, clusters[i], o.gap)) {
            merged = union(merged, clusters[i])
            clusters.splice(i, 1)
            changed = true
          }
        }
      }
      clusters.push(merged)
    }
    // Filtrage des régions. PAS de rejet « cluster pleine-page » : le garde-fou pleine-page
    // agit UNIQUEMENT par tracé, en amont (comme extract_images.py du banc). Une page peut
    // être ENTIÈREMENT un diagramme (Phildar p.3, grille dense couvrant ~90 % de la page) :
    // rejeter le cluster à cause de sa taille perdrait ce diagramme. La densité (minPaths)
    // suffit à écarter les pages non-diagramme (le texte n'émet pas de tracés).
    for (const c of clusters) {
      const w = c.x1 - c.x0
      const h = c.y1 - c.y0
      const { hw, vh, ...region } = c
      let small = false
      if (w < o.minW || h < o.minH) {
        if (w < o.smallMinW || h < o.smallMinH) { o.onReject?.(region, 'size'); continue }
        const hRules = countRuleLevels(hw, o.ruleSpan * w)
        const vRules = countRuleLevels(vh, o.ruleSpan * h)
        const framed = hRules >= o.frameHRules && vRules >= o.frameVRules && h >= o.frameAspect * w
        const ruled = hRules >= o.smallHRules && vRules >= o.smallVRules
        if (!ruled && !framed && !isTiled(hw, vh, o)) { o.onReject?.(region, 'small-no-grid'); continue }
        small = true
      }
      if ((c.count || 0) < o.minPaths) { o.onReject?.(region, 'density'); continue }
      const raster = (o.rasterBoxes || []).filter((r) => r.page === c.page)
      const dups = raster.filter((r) => iou(c, r) >= o.dedupIoU)
      const frames = dups.length ? framedRaster(c, raster, dups) : null
      if (dups.length && !frames) { o.onReject?.(region, 'raster-dup'); continue }
      regions.push({ ...region, ...(small ? { small: true } : {}), ...(frames ? { frames } : {}) })
    }
  }
  return regions
}

// Découpe un profil de densité 1D en segments de contenu, séparés par des gouttières
// (runs ≤ inkFloor de longueur ≥ gapMin). Rejette les segments < minLen. Indices inclusifs.
export function findGutters(profile, opts = {}) {
  const { gapMin = 48, minLen = 80, inkFloor = 0 } = opts
  const segs = []
  let start = -1
  let lastInk = -1
  let gap = 0
  for (let i = 0; i < profile.length; i++) {
    if (profile[i] > inkFloor) {
      if (start < 0) start = i
      lastInk = i
      gap = 0
    } else if (start >= 0) {
      gap++
      if (gap >= gapMin) {
        segs.push({ start, end: lastInk })
        start = -1
      }
    }
  }
  if (start >= 0) segs.push({ start, end: lastInk })
  return segs.filter((s) => s.end - s.start + 1 >= minLen)
}

// Profil de densité d'encre le long d'un axe, dans une bbox pixel, échantillonné.
// data = RGBA plat ; un pixel « encré » = canal R < inkThreshold.
export function computeInkProfile(data, width, bbox, axis, opts = {}) {
  const { inkThreshold = 200, step = 3 } = opts
  const { x0, y0, x1, y1 } = bbox
  if (axis === 'y') {
    const prof = Array.from({ length: Math.max(0, y1 - y0) }).fill(0)
    for (let y = y0; y < y1; y++) {
      let c = 0
      for (let x = x0; x < x1; x += step) {
        if (data[(y * width + x) * 4] < inkThreshold) c++
      }
      prof[y - y0] = c
    }
    return prof
  }
  const prof = Array.from({ length: Math.max(0, x1 - x0) }).fill(0)
  for (let x = x0; x < x1; x++) {
    let c = 0
    for (let y = y0; y < y1; y += step) {
      if (data[(y * width + x) * 4] < inkThreshold) c++
    }
    prof[x - x0] = c
  }
  return prof
}

// Détecte un treillis (grille) : beaucoup de lignes ET de colonnes « pleines » (couverture
// d'encre ≥ lineCov). `data` doit être la version SANS texte pour être fiable. Conservateur :
// au doute (peu de lignes) → false, ce qui fera garder la région entière en amont.
export function isGridCell(data, width, bbox, opts = {}) {
  const { inkThreshold = 200, step = 3, lineCov = 0.5, minLines = 4 } = opts
  const yProf = computeInkProfile(data, width, bbox, 'y', { inkThreshold, step })
  const xProf = computeInkProfile(data, width, bbox, 'x', { inkThreshold, step })
  const xSamples = Math.max(1, Math.ceil((bbox.x1 - bbox.x0) / step)) // max d'un profil Y (échantillonné en x)
  const ySamples = Math.max(1, Math.ceil((bbox.y1 - bbox.y0) / step)) // max d'un profil X (échantillonné en y)
  const rowLines = yProf.filter((v) => v >= lineCov * xSamples).length
  const colLines = xProf.filter((v) => v >= lineCov * ySamples).length
  return rowLines >= minLines && colLines >= minLines
}

// Étend une bbox le long d'un axe pour englober une seconde bbox adjacente.
function extend(a, b, axis) {
  return axis === 'y'
    ? { x0: a.x0, y0: a.y0, x1: a.x1, y1: b.y1 }
    : { x0: a.x0, y0: a.y0, x1: b.x1, y1: a.y1 }
}

// Découpe `bbox` le long de `axis` aux gouttières, classe chaque cellule (isGridCell),
// puis fusionne deux cellules adjacentes dès que leur frontière n'est PAS « grille|grille ».
// Renvoie des blocs { x0,y0,x1,y1, grid }. `data` = SANS texte.
function mergeAxis(data, width, bbox, axis, opts) {
  const segs = findGutters(computeInkProfile(data, width, bbox, axis, opts), opts)
  const base = axis === 'y' ? bbox.y0 : bbox.x0
  const cells = segs.length <= 1
    ? [bbox]
    : segs.map((s) => axis === 'y'
        ? { x0: bbox.x0, y0: base + s.start, x1: bbox.x1, y1: base + s.end + 1 }
        : { x0: base + s.start, y0: bbox.y0, x1: base + s.end + 1, y1: bbox.y1 })
  let cur = cells[0]
  let curGrid = isGridCell(data, width, cur, opts)
  if (cells.length === 1) return [{ ...cur, grid: curGrid }]
  const blocks = []
  for (let i = 1; i < cells.length; i++) {
    const g = isGridCell(data, width, cells[i], opts)
    // greedy : on garde la coupe quand le bloc courant a déjà une grille ET la cellule suivante
    // en est une ; sinon on attache (une non-grille entre deux grilles s'attache à une voisine,
    // les grilles restent séparées).
    if (curGrid && g) {                 // frontière grille|grille → on garde la coupe
      blocks.push({ ...cur, grid: true })
      cur = cells[i]; curGrid = true
    } else {                            // sinon on dissout la frontière (fusion, rien perdu)
      cur = extend(cur, cells[i], axis)
      curGrid = curGrid || g
    }
  }
  blocks.push({ ...cur, grid: curGrid })
  return blocks
}

// Coupe une région entre deux diagrammes titrés. `tops` : haut (pixels) de chaque titre situé dans la
// région. La coupe tombe au milieu de la bande blanche la plus proche AU-DESSUS du titre suivant, et
// non au ras du titre : les numéros d'axe d'un diagramme montent souvent plus haut que son titre.
// Sans bande d'au moins `minGap` pixels entre deux titres, pas de coupe à cet endroit.
export function cutAboveHeadings(data, width, region, tops, { minGap = 16, inkThreshold = 200 } = {}) {
  const sorted = [...new Set(tops)].sort((a, b) => a - b)
  if (sorted.length < 2) return [region]
  const profile = computeInkProfile(data, width, region, 'y', { inkThreshold, step: 1 })
  const out = []
  let y0 = region.y0
  for (let i = 1; i < sorted.length; i++) {
    let blank = 0
    for (let y = sorted[i]; y > Math.max(y0, sorted[i - 1]); y--) {
      if (!profile[y - region.y0]) { blank++; continue }
      if (blank >= minGap) {
        const cut = y + Math.ceil(blank / 2)
        out.push({ ...region, y0, y1: cut })
        y0 = cut
        break
      }
      blank = 0
    }
  }
  return [...out, { ...region, y0 }]
}

// Sépare une région : gouttières Y (bandes pleine largeur), puis X dans chaque bande-grille.
// Une bande non-grille est émise entière (référence), jamais sous-découpée. Bbox pixels absolus.
// NB sur `grid` : le drapeau signifie « ce bloc CONTIENT ≥1 cellule-grille » (par le OR greedy),
// pas « ce bloc est intégralement une grille » — une légende fusionnée à sa grille voisine reste
// `grid:true`. Suffisant ici (rien en aval ne dépend de `kind`) ; un futur consommateur (promotion
// en grille interactive) ne doit PAS supposer `kind` fiable au crop près.
export function splitRegionGuarded(data, width, region, opts = {}) {
  const out = []
  for (const yb of mergeAxis(data, width, region, 'y', opts)) {
    if (!yb.grid) { out.push(yb); continue }
    for (const xb of mergeAxis(data, width, yb, 'x', opts)) out.push(xb)
  }
  return out
}

// ─── Classifieur STRICT du kind final (D+E) ────────────────────────────────
// « Quadrillage + lignes » = assez de lignes régulièrement espacées sur les DEUX axes.
// DÉCOUPLÉ de isGridCell (qui reste la décision de DÉCOUPAGE) : ici on décide le kind
// FINAL d'une cellule / image. Décision STRUCTURELLE (compte de cellules) → robuste à la
// résolution. Calibré sur 11 cas réels étiquetés (Bonnet/Cella/torsades), 2026-07-14.
// `cvMax: 0.4` : la voie régulier+CV (10 ≤ min-axe < 20 lignes) sépare un VRAI chart au pas
// régulier (Cella, cv ≈ 0,00) d'un faux positif photo+texte (page Bonnet émise par le pipeline,
// cv ≈ 0,57 — les lignes de base du texte se comptent comme des rangs sur les données NON masquées) ;
// seuil 0,4 au milieu, large marge des deux côtés. Un vrai diagramme a un pas régulier → CV basse.
const GRID_STRICT = { inkThreshold: 200, step: 3, lineCov: 0.5, strong: 20, regMin: 10, cvMax: 0.4 }

// Centres des « lignes pleines » d'un profil : runs de bins ≥ lineCov*samples, fusionnés,
// centre de chaque run. Une ligne épaisse (plusieurs bins adjacents) compte pour UNE ligne.
function lineCenters(profile, samples, lineCov) {
  const thr = lineCov * samples
  const centers = []
  let start = -1
  for (let i = 0; i <= profile.length; i++) {
    const on = i < profile.length && profile[i] >= thr
    if (on && start < 0) start = i
    else if (!on && start >= 0) { centers.push((start + i - 1) / 2); start = -1 }
  }
  return centers
}

// Coefficient de variation (écart-type / moyenne) des écarts entre centres consécutifs.
// null si trop peu de centres. Un treillis régulier → CV ~0 ; des filets irréguliers → CV élevé.
function spacingCV(centers) {
  if (centers.length < 3) return null
  const gaps = []
  for (let i = 1; i < centers.length; i++) gaps.push(centers[i] - centers[i - 1])
  const m = gaps.reduce((a, b) => a + b, 0) / gaps.length
  if (m === 0) return null
  const v = gaps.reduce((a, b) => a + (b - m) ** 2, 0) / gaps.length
  return Math.sqrt(v) / m
}

export function classifyGridStrict(data, width, bbox, opts = {}) {
  const o = { ...GRID_STRICT, ...opts }
  const xSamples = Math.max(1, Math.ceil((bbox.x1 - bbox.x0) / o.step)) // max d'un profil Y
  const ySamples = Math.max(1, Math.ceil((bbox.y1 - bbox.y0) / o.step)) // max d'un profil X
  const rowC = lineCenters(computeInkProfile(data, width, bbox, 'y', o), xSamples, o.lineCov) // horizontales
  const colC = lineCenters(computeInkProfile(data, width, bbox, 'x', o), ySamples, o.lineCov) // verticales
  const minAxe = Math.min(rowC.length, colC.length)
  if (minAxe >= o.strong) return true            // treillis dense = grille sans ambiguïté
  if (minAxe < o.regMin) return false            // pas assez de lignes sur un axe
  const cv = spacingCV(rowC.length <= colC.length ? rowC : colC) // régularité de l'axe limitant
  return cv != null && cv <= o.cvMax
}

// Variante pour une IMAGE raster embarquée (pixels natifs) : grille au seuil strict, OU
// grille en comptant comme encre les gris clairs jusqu'à 230. Des filets de grille gris
// clair (Dorn p5, gris 222) échappent au seuil 200 et le diagramme partait en galerie.
// En second essai seulement : un verdict grille du seuil strict n'est jamais retiré (un
// diagramme à cases colorées pâles peut fusionner ses lignes à 230). Et seulement sur
// fond de page blanc : à 230, la texture d'une photo claire (porte peinte, toile de
// broderie, lattes de bois) se lit en treillis. Mesuré sur 212 PDF du corpus, les
// diagrammes ainsi rattrapés ont au moins 54 % de pixels blanc papier, les photos au
// plus 27 %. Réservé aux images raster : les régions vectorielles gardent
// classifyGridStrict (11 cas calibrés de tools/grid-signatures.mjs).
const RASTER_LIGHT_INK = 230
const PAPER_WHITE = 250 // composante minimale d'un pixel « blanc papier »
const PAPER_MIN_SHARE = 0.4

// Part des pixels (échantillonnés au pas `step` sur les deux axes) dont les trois
// composantes sont au moins PAPER_WHITE.
function paperWhiteShare(data, width, bbox, step) {
  let n = 0
  let white = 0
  for (let y = bbox.y0; y < bbox.y1; y += step) {
    for (let x = bbox.x0; x < bbox.x1; x += step) {
      const j = (y * width + x) * 4
      n++
      if (data[j] >= PAPER_WHITE && data[j + 1] >= PAPER_WHITE && data[j + 2] >= PAPER_WHITE) white++
    }
  }
  return n ? white / n : 0
}

export function classifyRasterGrid(data, width, bbox) {
  if (classifyGridStrict(data, width, bbox)) return true
  if (paperWhiteShare(data, width, bbox, GRID_STRICT.step) < PAPER_MIN_SHARE) return false
  return classifyGridStrict(data, width, bbox, { inkThreshold: RASTER_LIGHT_INK })
}
