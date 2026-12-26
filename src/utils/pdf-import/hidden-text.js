// Texte présent dans le PDF mais jamais peint, parce qu'il tombe hors du cadre de découpe en
// vigueur. Cas réel (p12 et p48 à p61) : la légende de chaque diagramme est
// un autre PDF placé dans la mise en page puis rogné à un seul symbole. Toute la légende d'origine,
// dans une autre langue, reste dans le fichier ; pdf.js la rend avec le reste du texte.
// Le critère est l'invisibilité, jamais la langue : une légende bilingue visible reste entière.
// Le mode de rendu 3 (texte transparent) n'est PAS retenu : c'est la couche de texte d'une page
// numérisée, le seul texte utile de ces PDF.
// Aucun import pdfjs ni Vue : le module est aussi chargé côté Node.

// `maxImageSize` à passer à getDocument quand un document n'est ouvert que pour son texte : lire les
// opérations d'une page décode ses images, de loin le plus coûteux, or le texte n'en a pas besoin.
export const TEXT_ONLY_MAX_IMAGE_SIZE = 1

// Codes des opérations pdf.js lues ici, recopiés pour ne pas dépendre du build. Le test
// pdf-import-hidden-text.spec.js les compare à ceux du pdf.js installé.
export const HIDDEN_TEXT_OPS = {
  setGState: 9, save: 10, restore: 11, transform: 12, clip: 29, eoClip: 30, beginText: 31,
  setCharSpacing: 33, setWordSpacing: 34, setHScale: 35, setLeading: 36, setFont: 37,
  setTextRise: 39, moveText: 40, setLeadingMoveText: 41, setTextMatrix: 42, nextLine: 43,
  showText: 44, paintFormXObjectBegin: 74, paintFormXObjectEnd: 75, beginAnnotation: 80,
  endAnnotation: 81, constructPath: 91,
}
const O = HIDDEN_TEXT_OPS

const IDENTITY = [1, 0, 0, 1, 0, 0]
// Boîte d'un glyphe, en part du corps : généreuse, pour qu'un doute garde le texte.
const ASCENT = 1
const DESCENT = 0.3
// Écart admis (points) entre l'origine d'un glyphe et la ligne de base de son item.
const MATCH_TOL = 1
// Maille (points) du quadrillage qui sert à retrouver les glyphes proches d'un item.
const CELL = 24

const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
]

// Rectangle [x0, y0, x1, y1] transformé par m, en boîte englobante.
function bbox(m, [x0, y0, x1, y1]) {
  const xs = []
  const ys = []
  for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) {
    xs.push(m[0] * x + m[2] * y + m[4])
    ys.push(m[1] * x + m[3] * y + m[5])
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

const intersect = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]
const outside = (b, clip) => b[2] <= clip[0] || b[0] >= clip[2] || b[3] <= clip[1] || b[1] >= clip[3]

// Suit une liste d'opérations pdf.js et rend chaque glyphe non blanc avec sa position et sa
// visibilité : [{ x, y, unicode, hidden }], en points PDF. `view` : boîte visible de la page.
// `fontOf(nom)` : police pdf.js, ou null. Un cadre non rectangulaire est remplacé par sa boîte
// englobante, donc plus grand que le vrai : l'erreur va toujours vers la conservation du texte.
export function placeGlyphs(ops, view, fontOf) {
  const glyphs = []
  const stack = []
  let pendingClip = false
  let s = {
    ctm: IDENTITY, clip: view, tm: IDENTITY, x: 0, y: 0, lineX: 0, lineY: 0,
    font: null, size: 0, dir: 1, charSp: 0, wordSp: 0, hScale: 1, leading: 0, rise: 0,
  }
  const setFont = ([name, size]) => {
    s.font = fontOf(name)
    s.size = Math.abs(size)
    s.dir = size < 0 ? -1 : 1
  }
  const move = (dx, dy) => {
    s.x = s.lineX += dx
    s.y = s.lineY += dy
  }
  const show = (list) => {
    const { font, size, dir } = s
    const scale = size * (font?.fontMatrix?.[0] || 0.001)
    // Police inconnue, à dessin libre (Type 3) ou verticale : boîte incertaine, glyphe tenu pour visible.
    const sure = !!font && !font.isType3Font && !font.vertical
    const m = mul(s.ctm, s.tm)
    for (const g of list) {
      if (typeof g === 'number') { s.x -= (g * size / 1000) * s.hScale * dir; continue }
      if (!g) continue
      const w = g.width * scale
      if (g.unicode?.trim()) {
        const y = s.y + s.rise
        const box = bbox(m, [s.x, y - DESCENT * size * dir, s.x + w * s.hScale * dir, y + ASCENT * size * dir])
        glyphs.push({
          x: m[0] * s.x + m[2] * y + m[4],
          y: m[1] * s.x + m[3] * y + m[5],
          unicode: g.unicode,
          hidden: sure && outside(box, s.clip),
        })
      }
      s.x += (w + ((g.isSpace ? s.wordSp : 0) + s.charSp) * dir) * s.hScale * dir
    }
  }

  for (let i = 0; i < ops.fnArray.length; i++) {
    const a = ops.argsArray[i]
    switch (ops.fnArray[i]) {
      case O.save: case O.beginAnnotation: stack.push({ ...s }); break
      case O.restore: case O.endAnnotation: case O.paintFormXObjectEnd: s = stack.pop() || s; break
      case O.transform: s.ctm = mul(s.ctm, a); break
      case O.paintFormXObjectBegin:
        stack.push({ ...s })
        if (a[0]) s.ctm = mul(s.ctm, a[0])
        if (a[1]) s.clip = intersect(s.clip, bbox(s.ctm, a[1]))
        break
      // Le cadre de découpe est annoncé avant le tracé qui le définit.
      case O.clip: case O.eoClip: pendingClip = true; break
      case O.constructPath:
        if (pendingClip && a[2]?.length >= 4) s.clip = intersect(s.clip, bbox(s.ctm, a[2]))
        pendingClip = false
        break
      case O.setGState: for (const [key, value] of a[0]) if (key === 'Font') setFont(value); break
      case O.setFont: setFont(a); break
      case O.beginText: s.tm = IDENTITY; s.x = s.y = s.lineX = s.lineY = 0; break
      case O.setTextMatrix: s.tm = a[0]; s.x = s.y = s.lineX = s.lineY = 0; break
      case O.setCharSpacing: s.charSp = a[0]; break
      case O.setWordSpacing: s.wordSp = a[0]; break
      case O.setHScale: s.hScale = a[0] / 100; break
      case O.setLeading: s.leading = -a[0]; break
      case O.setTextRise: s.rise = a[0]; break
      case O.moveText: move(a[0], a[1]); break
      case O.setLeadingMoveText: s.leading = a[1]; move(a[0], a[1]); break
      case O.nextLine: move(0, s.leading); break
      case O.showText: show(a[0]); break
    }
  }
  return glyphs
}

// Vrai si l'origine du glyphe tombe sur la ligne de base de l'item, dans sa longueur.
function onBaseline(g, it) {
  const [a, b, , , e, f] = it.transform
  const n = Math.hypot(a, b) || 1
  const along = ((g.x - e) * a + (g.y - f) * b) / n
  const across = ((g.y - f) * a - (g.x - e) * b) / n
  return Math.abs(across) <= MATCH_TOL && along >= -MATCH_TOL && along <= it.width + MATCH_TOL
}

const plain = (str) => str.normalize('NFKC').replace(/\s/g, '')

// Glyphes qui, écrits à la suite à partir du rang k, épellent `word` ; null sinon. L'épellation
// distingue l'item d'un autre texte écrit au même endroit (légende visible par-dessus la légende rognée).
function spell(glyphs, k, word) {
  let done = 0
  const run = []
  for (let i = k; done < word.length; i++) {
    const u = glyphs[i] && plain(glyphs[i].unicode)
    if (!u || !word.startsWith(u, done)) return null
    done += u.length
    run.push(glyphs[i])
  }
  return run
}

// Retire les items dont aucun glyphe n'est peint. Un item dont les glyphes ne sont pas retrouvés, ou
// dont un seul est visible, reste. Rend le tableau d'origine si rien ne part.
export function dropHiddenItems(items, glyphs) {
  if (!glyphs.some((g) => g.hidden)) return { items, hidden: 0 }
  const grid = new Map()
  const key = (cx, cy) => `${cx},${cy}`
  glyphs.forEach((g, i) => {
    const k = key(Math.floor(g.x / CELL), Math.floor(g.y / CELL))
    if (!grid.has(k)) grid.set(k, [])
    grid.get(k).push(i)
  })
  const isHidden = (it) => {
    const word = typeof it?.str === 'string' ? plain(it.str) : ''
    if (!word) return false
    const [a, b, , , e, f] = it.transform
    const n = Math.hypot(a, b) || 1
    const ends = [[e, e + (it.width * a) / n], [f, f + (it.width * b) / n]]
    const [xs, ys] = ends.map((v) => [Math.min(...v) - MATCH_TOL, Math.max(...v) + MATCH_TOL].map((c) => Math.floor(c / CELL)))
    let found = false
    for (let cx = xs[0]; cx <= xs[1]; cx++) {
      for (let cy = ys[0]; cy <= ys[1]; cy++) {
        for (const i of grid.get(key(cx, cy)) || []) {
          const run = onBaseline(glyphs[i], it) && spell(glyphs, i, word)
          if (!run) continue
          if (run.some((g) => !g.hidden)) return false
          found = true
        }
      }
    }
    return found
  }
  const kept = items.filter((it) => !isHidden(it))
  return kept.length === items.length ? { items, hidden: 0 } : { items: kept, hidden: items.length - kept.length }
}

// Items d'une page sans le texte hors cadre : { items, hidden } (`hidden` = nombre d'items écartés).
// Best-effort : toute erreur garde tous les items.
export async function splitHiddenText(page, items) {
  try {
    const ops = await page.getOperatorList()
    const fontOf = (name) => (page.commonObjs.has(name) ? page.commonObjs.get(name) : null)
    return dropHiddenItems(items, placeGlyphs(ops, page.view, fontOf))
  } catch {
    return { items, hidden: 0 }
  }
}
