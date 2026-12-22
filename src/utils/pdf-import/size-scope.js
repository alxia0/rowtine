// Portée par taille lue dans un TITRE de section à l'import (spec 2026-12-18 §3.3). Module pur,
// sans alias `@/` : le banc de mesure l'importe hors Vite.
// Règle d'or : un doute = aucune portée. Une portée trop large cacherait des rangs utiles.
//
// Rend { status, sizes? } :
//   'none'        le titre ne parle pas d'une portée ;
//   'all'         il vise toutes les tailles (aucune portée à poser) ;
//   'scoped'      `sizes` = libellés du patron visés, dans l'ordre du patron ;
//   'unresolved'  il parle de tailles, mais au moins un jeton n'est pas lisible.

const SIZE_WORD = String.raw`(?:sizes?|tailles?|gr(?:ö|o|oe)(?:ß|ss)en?|tallas?|taglia|taglie|maten|maat)`
const ONLY_WORD = String.raw`(?:only|uniquement|seulement|nur|solo|s[óo]lo|alleen)`
const SIZE_TITLE_RE = new RegExp(String.raw`^(?:${ONLY_WORD}\s+)?${SIZE_WORD}(?![\p{L}])\s*(.*)$`, 'iu')
const ALL_SIZES_RE = /^(?:all sizes|toutes les tailles|alle gr(?:ö|o|oe)(?:ß|ss)en|todas las tallas|alle maten|tutte le taglie)\b/i
// Suffixe « (n) » : un dédoublonnage du moteur seulement derrière « only/uniquement… ». Ailleurs
// « Tailles 1 (2) » est une liste de tailles, la lire comme un suffixe cacherait la taille 2.
const DEDUP_SUFFIX_RE = new RegExp(String.raw`(?<![\p{L}])(${ONLY_WORD})\s*:?\s*\(\d{1,2}\)\s*$`, 'iu')
const ONLY_RE = new RegExp(String.raw`(?<![\p{L}])${ONLY_WORD}(?![\p{L}])`, 'giu')
const LIST_SEPARATOR_RE = /\s*(?:,|&|(?<![\p{L}])(?:and|und|et|y|en|e)(?![\p{L}]))\s*/iu
const RANGE_SEPARATOR_RE = /\s+(?:à|a|to|bis|t\/m)\s+|\s*[-–—]\s*/giu
const UNIT_RE = /(?<![\p{L}])(?:mois|months?|mths?|ans|an|years?|yrs?|monate?n?|jahre?n?|meses|mes|años?|jaar|maanden|maand|mesi|anni)(?![\p{L}])/giu
// Le premier mot après « Size » doit ressembler à une taille, sinon ce n'est pas une portée
// (« Size chart », « Taille des aiguilles »).
const LOOKS_LIKE_SIZE_RE = /^(?:\(\s*)?(?:[-–]|\d|(?:XXS|XS|S|M|L|XL|XXL|[2-6]XL)(?![\p{L}]))/iu
// « Taille 53 cm » est une mesure.
const MEASURE_RE = /\d\s*(?:cm|mm|inch(?:es)?)(?![\p{L}])/iu
// Tiret de liaison devant « Only » (« … - (8) – Only ») : pas une position vide.
const DASH_BEFORE_ONLY_RE = new RegExp(String.raw`\s+[–—]\s+(?=${ONLY_WORD}\s*:?$)`, 'iu')
const DASH_PLACEHOLDER_RE = /^[-–—]$/
const SPACED_DASH_RE = /([^\s(),\-–—])\s+[-–—]\s+(?=[^\s(),\-–—])/g

const fold = (s) => String(s).trim().replace(/\s+/g, ' ').replace(/ ?[-–—] ?/g, '-').toUpperCase()
const bare = (s) => fold(String(s).replace(UNIT_RE, ''))

// Index du libellé désigné par `token` : exact d'abord, puis sans unité d'âge si UN SEUL libellé
// répond. -1 sinon.
function labelIndex(labels, token) {
  const exact = labels.findIndex((l) => fold(l) === fold(token))
  if (exact >= 0) return exact
  const key = bare(token)
  if (!key) return -1
  const hits = labels.flatMap((l, i) => (bare(l) === key ? [i] : []))
  return hits.length === 1 ? hits[0] : -1
}

// Un morceau de liste : un libellé, ou une plage dont les DEUX bouts sont des libellés.
function partIndexes(labels, part) {
  const one = labelIndex(labels, part)
  if (one >= 0) return [one]
  for (const m of part.matchAll(RANGE_SEPARATOR_RE)) {
    const a = labelIndex(labels, part.slice(0, m.index))
    const b = labelIndex(labels, part.slice(m.index + m[0].length))
    if (a < 0 || b < 0) continue
    const lo = Math.min(a, b)
    return Array.from({ length: Math.abs(a - b) + 1 }, (_, k) => lo + k)
  }
  return null
}

function citedIndexes(labels, rest) {
  const whole = labelIndex(labels, rest)
  if (whole >= 0) return [whole]
  // Notation par position, comme les vecteurs de chiffres : « XS (-, -) (2XL, -) ».
  const tokens = rest.split(/[\s,()]+/).filter(Boolean)
  if (tokens.some((tk) => DASH_PLACEHOLDER_RE.test(tk))) {
    if (tokens.length !== labels.length) return null
    const out = []
    for (const [i, tk] of tokens.entries()) {
      if (DASH_PLACEHOLDER_RE.test(tk)) continue
      if (fold(tk) !== fold(labels[i])) return null
      out.push(i)
    }
    return out.length ? out : null
  }
  const listed = rest.replace(/\s*[()]\s*/g, ',').split(LIST_SEPARATOR_RE).filter((p) => p.trim())
  const out = []
  for (const part of listed) {
    const found = partIndexes(labels, part.trim())
    if (!found) return null
    out.push(...found)
  }
  return out.length ? out : null
}

export function resolveSizeScope(title, sizeLabels) {
  if (!Array.isArray(sizeLabels) || sizeLabels.length < 2) return { status: 'none' }
  const text = String(title ?? '').trim().replace(DEDUP_SUFFIX_RE, '$1').replace(DASH_BEFORE_ONLY_RE, ' ')
  if (ALL_SIZES_RE.test(text)) return { status: 'all' }
  const m = SIZE_TITLE_RE.exec(text)
  if (!m) return { status: 'none' }
  const rest = m[1].replace(ONLY_RE, ' ').replace(/[\s:.]+$/, '').replace(/^[\s:.]+/, '').replace(/\s+/g, ' ')
  if (!rest || MEASURE_RE.test(rest) || !(LOOKS_LIKE_SIZE_RE.test(rest) || labelIndex(sizeLabels, rest.split(/[\s,]/)[0]) >= 0)) {
    return { status: 'none' }
  }
  // « L – 5XL » est une plage, « (-) » une position vide : on ne colle que les tirets entre deux jetons.
  const found = citedIndexes(sizeLabels, rest.replace(SPACED_DASH_RE, '$1-'))
  if (!found) return { status: 'unresolved' }
  const indexes = [...new Set(found)].sort((a, b) => a - b)
  if (indexes.length >= sizeLabels.length) return { status: 'all' }
  return { status: 'scoped', sizes: indexes.map((i) => sizeLabels[i]) }
}

// Diagramme « CHART A SIZES XL-5XL -PART 1 » (Croissant) : la portée est au milieu du titre.
const CHART_PREFIX_RE = new RegExp(String.raw`^(?:chart|diagram|diagramm|diagramme|grille)\s+\S{1,4}\s+(?=${SIZE_WORD}(?![\p{L}]))`, 'iu')
const PART_SUFFIX_RE = /\s*[-–—]?\s*(?:part|partie|teil|parte|deel)\s*\d{1,2}$/i

// Index de la première étape qui donne un NOMBRE à une taille hors de `sizes` ; -1 si aucune.
export function spillIndex(steps, sizes, sizeLabels) {
  const n = sizeLabels.length
  const outside = sizeLabels.flatMap((l, i) => (sizes.includes(l) ? [] : [i]))
  return (steps || []).findIndex((st) =>
    [...(st.c || []), st.total || []].some((v) => v.length === n && outside.some((i) => /\d/.test(v[i]))),
  )
}

// Portée à poser sur une section importée. `steps` porte les vecteurs de chiffres par taille
// (`c`, `total`). Rend {} ou { sizes } ou { sizes, warning: 'check' } ou
// { warning: 'unresolved' | 'overflow' }.
// Garde-fou de débordement (spec §3.3 règle 6) : un bloc dont la fin n'est pas titrée avale des
// rangs communs, qui se trahissent par un NOMBRE donné à une taille hors portée (un « - » à ces
// tailles confirme au contraire la portée). Portée visant au plus la moitié des tailles : pas
// posée ; au-delà : posée, et signalée pour vérification.
export function sectionScope(title, steps, sizeLabels, kind) {
  const text = String(title ?? '').trim()
  if (kind === 'diagramme' && CHART_PREFIX_RE.test(text)) {
    // Légende sans rangs : ni garde-fou de débordement, ni alerte sur un titre illisible.
    const chart = resolveSizeScope(text.replace(CHART_PREFIX_RE, '').replace(PART_SUFFIX_RE, ''), sizeLabels)
    return chart.status === 'scoped' ? { sizes: chart.sizes } : {}
  }
  const scope = resolveSizeScope(title, sizeLabels)
  if (scope.status === 'unresolved') return { warning: 'unresolved' }
  if (scope.status !== 'scoped') return {}
  const n = sizeLabels.length
  const spills = spillIndex(steps, scope.sizes, sizeLabels) >= 0
  if (!spills) return { sizes: scope.sizes }
  return scope.sizes.length * 2 <= n ? { warning: 'overflow' } : { sizes: scope.sizes, warning: 'check' }
}
