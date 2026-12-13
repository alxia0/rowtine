// Détection pure d'une police de symboles sur une page PDF (diagrammes écrits en texte).
// Aucun import pdfjs ni Vue : le module est aussi chargé côté Node.

// Seuils sur une page : au moins 150 glyphes de la police de symboles, et au moins 40 %
// de tous les glyphes de la page.
export const MIN_GLYPHS = 150
export const MIN_SHARE = 0.4
// Marge ajoutée autour de la boîte, en points PDF.
export const BOX_PAD = 3
// Délai maximal (ms) d'attente d'une police encore en chargement après getOperatorList.
export const FONT_WAIT_MS = 1500

const SYMBOL_NAME_PARTS = [
  'kunst',
  'stricken',
  'knit',
  'stitch',
  'lainesym',
  'jknit',
  'lindasym',
  'symbol',
  'wingding',
  'dingbat',
  'chart',
]

// Vrai si le nom réel de la police évoque une police de symboles (préfixe de sous-ensemble
// `ABCDEF+` ignoré, insensible à la casse).
export function isSymbolFontName(realName) {
  if (typeof realName !== 'string' || !realName) return false
  const name = realName.replace(/^[A-Z]{6}\+/, '').toLowerCase()
  return SYMBOL_NAME_PARTS.some((part) => name.includes(part))
}

// Noms de polices de symboles de tricot, pour le retrait SOUS le seuil de zone. Plus étroits que
// SYMBOL_NAME_PARTS : un simple « chart », « kunst », « knit » ou « stitch » se trouve aussi dans
// des polices de texte (Charter, KunstlerScript, Knitwear, Stitches) qu'on ne doit jamais effacer.
// Noms réels vus dans les PDF à police de diagramme : kunststricken (Creamohne), Lainesymbols,
// StitchFiddle, Lindaknitting1, JKnit.
const KNITTING_FONT_RES = [
  /kunststrick/,
  /stitchfiddle/,
  /lainesym/,
  /lindasym/,
  /lindaknit/,
  /jknit/,
  /(?:knit|stitch)[\w-]*(?:sym|font|chart)/,
  /chart(?!er)/,
]

// Vrai si le nom évoque une police de symboles de tricot propre (et non une police générique de
// puces comme Symbol ou Wingdings, ni une police de texte au nom trompeur).
export function isKnittingSymbolFontName(realName) {
  if (typeof realName !== 'string' || !realName) return false
  const name = realName.replace(/^[A-Z]{6}\+/, '').toLowerCase()
  return KNITTING_FONT_RES.some((re) => re.test(name))
}

// Un glyphe de diagramme, ou une suite de glyphes séparés par des blancs (Knits-to-Wear :
// « C I C Q F ») : jamais un mot (pas de suite de 3 lettres), et soit 3 caractères au plus, soit
// des morceaux de 2 caractères au plus.
function looksLikeGlyph(str) {
  const t = typeof str === 'string' ? str.trim() : ''
  if (!t || /\p{L}{3}/u.test(t)) return false
  return t.length <= 3 || t.split(/\s+/).every((tok) => tok.length <= 2)
}

// Chiffres et espaces seulement (au moins un chiffre, vérifié à part).
const NUMERIC_LABEL_RE = /^[\d\s]+$/

// Sépare les items d'une page : renvoie null si aucune police de symboles ne passe les
// deux seuils, sinon { box, rest } avec box en points PDF (y vers le haut) englobant tous
// les items des polices retirées, marge BOX_PAD comprise, plus les étiquettes numériques
// collées au diagramme, et rest = les autres items.
export function splitSymbolFont(items, nameOf) {
  const counts = new Map()
  let total = 0
  for (const it of items) {
    if (!it || typeof it.str !== 'string' || !it.str.trim()) continue
    counts.set(it.fontName, (counts.get(it.fontName) || 0) + it.str.length)
    total += it.str.length
  }
  if (!total) return null

  const symbolFonts = new Set()
  let symbolGlyphs = 0
  for (const [fontName, n] of counts) {
    if (isSymbolFontName(nameOf(fontName))) {
      symbolFonts.add(fontName)
      symbolGlyphs += n
    }
  }
  if (symbolGlyphs < MIN_GLYPHS || symbolGlyphs / total < MIN_SHARE) return null

  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  const others = []
  for (const it of items) {
    if (!symbolFonts.has(it.fontName)) {
      others.push(it)
      continue
    }
    if (typeof it.str !== 'string' || !it.str.trim()) continue
    const x = it.transform[4]
    const y = it.transform[5]
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x + it.width)
    y1 = Math.max(y1, y + it.height)
  }
  const box = { x0: x0 - BOX_PAD, y0: y0 - BOX_PAD, x1: x1 + BOX_PAD, y1: y1 + BOX_PAD }

  // Étiquettes numériques du diagramme (numéros de rang ou de maille) écrites dans une autre
  // police : retirées si leur origine tombe dans la hauteur de la boîte des glyphes (marge
  // comprise) et dans sa largeur élargie de 2 marges à gauche et 1 à droite. Un seul passage sur
  // la boîte des glyphes, puis la boîte s'étend pour les inclure, sans nouvelle marge.
  const rest = []
  const labels = []
  for (const it of others) {
    const isLabel =
      typeof it?.str === 'string' &&
      NUMERIC_LABEL_RE.test(it.str) &&
      /\d/.test(it.str) &&
      it.transform[5] >= box.y0 && it.transform[5] <= box.y1 &&
      it.transform[4] >= box.x0 - 2 * BOX_PAD && it.transform[4] <= box.x1 + BOX_PAD
    if (isLabel) labels.push(it)
    else rest.push(it)
  }
  for (const it of labels) {
    // Étendue selon le sens du texte : `width` court le long de la ligne de base, `height`
    // perpendiculairement. Une colonne de numéros tournée d'un quart de tour monte en y.
    const [a, b, , , x, y] = it.transform
    const n = Math.hypot(a, b) || 1
    const cos = a / n
    const sin = b / n
    const ex = it.width * cos
    const ey = it.width * sin
    const px = -it.height * sin
    const py = it.height * cos
    const xs = [x, x + ex, x + px, x + ex + px]
    const ys = [y, y + ey, y + py, y + ey + py]
    box.x0 = Math.min(box.x0, ...xs)
    box.y0 = Math.min(box.y0, ...ys)
    box.x1 = Math.max(box.x1, ...xs)
    box.y1 = Math.max(box.y1, ...ys)
  }
  return { box, rest }
}

// Retire du texte les items-glyphes d'une police de symboles de tricot (isKnittingSymbolFontName,
// looksLikeGlyph), sans créer de zone. Les polices génériques de puces (Symbol, Wingdings...) restent dans le texte.
// Sert sous le seuil de zone : Creamohne p4 (légende des symboles) n'a que 28 glyphes en police
// de symboles, trop peu pour une zone, mais ils restent collés au texte voisin (« .r knit (k) »)
// et fabriquent de faux titres de section. Renvoie le même tableau si rien n'est retiré.
export function stripSymbolFontItems(items, nameOf) {
  const kept = items.filter(
    (it) => !(it && looksLikeGlyph(it.str) && isKnittingSymbolFontName(nameOf(it.fontName))),
  )
  return kept.length === items.length ? items : kept
}

// Attend (au plus FONT_WAIT_MS) la résolution d'une police encore en chargement, par la forme
// à rappel de commonObjs.get. Renvoie '' si le délai s'écoule. Aucun minuteur ne reste pendant.
function waitFont(page, n) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(''), FONT_WAIT_MS)
    try {
      page.commonObjs.get(n, (font) => {
        clearTimeout(timer)
        resolve(font?.name || '')
      })
    } catch {
      clearTimeout(timer)
      resolve('')
    }
  })
}

// Résout le nom réel des polices données (fontName interne pdfjs -> nom du fichier de police).
// `cache` (Map fontName -> nom réel) vit le temps d'un document : une police déjà vue ne
// rappelle pas getOperatorList. Un échec est mémorisé par une chaîne vide.
async function resolveFontNames(page, fontNames, cache) {
  const missing = fontNames.filter((n) => !cache.has(n))
  if (!missing.length) return
  let opOk = false
  try {
    await page.getOperatorList()
    opOk = true
  } catch {
    // erreur ignorée : les polices restent non résolues
  }
  // En parallèle : toutes les polices de la page sont résolues, une police jamais chargée ne
  // doit pas coûter FONT_WAIT_MS à elle seule, une fois par police.
  await Promise.all(
    missing.map(async (n) => {
      let real = ''
      try {
        if (page.commonObjs.has(n)) real = page.commonObjs.get(n)?.name || ''
        else if (opOk) real = await waitFont(page, n)
      } catch {
        real = ''
      }
      cache.set(n, typeof real === 'string' ? real : '')
    }),
  )
}

// Lit le texte d'une page et en retire la police de symboles éventuelle.
// Renvoie { items, styles, zone } : zone = boîte des symboles (points PDF) ou null. Sans zone,
// items peut quand même avoir perdu des glyphes de police de tricot sous le seuil
// (stripSymbolFontItems, Creamohne p4) ; sinon ce sont tous les items d'origine. Ne lève que si
// getTextContent lui-même échoue.
export async function readPageText(page, cache) {
  const content = await page.getTextContent()
  const items = content.items
  const styles = content.styles
  const fallback = { items, styles, zone: null }
  try {
    const glyphs = new Map()
    for (const it of items) {
      if (!it || typeof it.str !== 'string' || !it.str.trim()) continue
      glyphs.set(it.fontName, (glyphs.get(it.fontName) || 0) + it.str.length)
    }
    // Toutes les polices de la page : le nom réel de chacune est résolu (une fois par document,
    // grâce au cache) pour retirer aussi une police de symboles sous le seuil de zone.
    const candidates = [...glyphs.keys()]
    if (!candidates.length) return fallback
    await resolveFontNames(page, candidates, cache)
    const nameOf = (f) => cache.get(f) || ''
    const split = splitSymbolFont(items, nameOf)
    if (!split) {
      const stripped = stripSymbolFontItems(items, nameOf)
      return stripped === items ? fallback : { items: stripped, styles, zone: null }
    }
    return { items: split.rest, styles, zone: split.box }
  } catch {
    return fallback
  }
}
