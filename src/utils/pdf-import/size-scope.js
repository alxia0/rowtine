// Portée par taille lue dans un TITRE de section à l'import (spec 2026-12-18 §3.3). Module pur,
// sans alias `@/` : le banc de mesure l'importe hors Vite.
// Règle d'or : un doute = aucune portée. Une portée trop large cacherait des rangs utiles.
//
// Rend { status, sizes? } :
//   'none'        le titre ne parle pas d'une portée ;
//   'all'         il vise toutes les tailles (aucune portée à poser) ;
//   'scoped'      `sizes` = libellés du patron visés, dans l'ordre du patron ;
//   'unresolved'  il parle de tailles, mais au moins un jeton n'est pas lisible.

export const SIZE_WORD = String.raw`(?:sizes?|tailles?|gr(?:ö|o|oe)(?:ß|ss)en?|tallas?|taglia|taglie|maten|maat)`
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

// Étiquette de portée posée en tête d'un bloc de rangs, au milieu d'une partie (« Only sizes S and L: »,
// « All sizes: », « All other sizes: », « Continue as follows (all sizes): », « SECTION 3: »). Ce n'est pas
// un nouvel élément du vêtement : la suite du MÊME élément pour certaines tailles. assemble.js la rattache à
// la partie qui précède (scope-attach.js). Rend { type, sizes? } :
//   'none'        pas une étiquette ;
//   'section'     un numéro d'étape du patron (« SECTION 3 ») ;
//   'scoped'      « seulement » certaines tailles, `sizes` = libellés du patron visés ;
//   'all'         toutes les tailles (« All sizes », « Continue as follows (all sizes) ») ;
//   'other'       « All other sizes » : le complément des étiquettes précédentes de la partie ;
//   'unresolved'  elle parle de tailles « seulement », mais un jeton n'est pas lisible.
// Sans mot « seulement » (« Size S », « Taille XS »), c'est un titre de bloc par taille, jamais une étiquette.
const SECTION_LABEL_RE = /^(?:section|abschnitt|secci[óo]n|sezione)\s+\d{1,2}$/i
const OTHER_SIZES_RE = new RegExp(
  String.raw`^(?:all\s+(?:the\s+)?(?:other|remaining)\s+sizes|toutes\s+les\s+autres\s+tailles|alle\s+(?:anderen|[üu]brigen|restlichen)\s+gr(?:ö|o|oe)(?:ß|ss)en|todas\s+las\s+dem[aá]s\s+tallas|alle\s+overige\s+maten)(?![\p{L}])`,
  'iu',
)
const ALL_SIZES_PAREN_RE = /\(\s*(?:all sizes|toutes les tailles|alle gr(?:ö|o|oe)(?:ß|ss)en|todas las tallas|alle maten|tutte le taglie)\s*\)$/i
export function resolveScopeLabel(title, sizeLabels) {
  const text = String(title ?? '').trim().replace(/\s*[:.]+$/, '')
  // Patron à une seule taille : rien à rattacher, le découpage ne change pas.
  if (!Array.isArray(sizeLabels) || sizeLabels.length < 2) return { type: 'none' }
  if (SECTION_LABEL_RE.test(text)) return { type: 'section' }
  if (OTHER_SIZES_RE.test(text)) return { type: 'other' }
  if (ALL_SIZES_PAREN_RE.test(text)) return { type: 'all' }
  const scope = resolveSizeScope(text, sizeLabels)
  const hasOnly = new RegExp(String.raw`(?<![\p{L}])${ONLY_WORD}(?![\p{L}])`, 'iu').test(text)
  if (scope.status === 'all') return ALL_SIZES_RE.test(text) || hasOnly ? { type: 'all' } : { type: 'none' }
  if (!hasOnly) return { type: 'none' }
  if (scope.status === 'scoped') return { type: 'scoped', sizes: scope.sizes }
  return scope.status === 'unresolved' ? { type: 'unresolved' } : { type: 'none' }
}

// Titre de DIAGRAMME : la portée peut être au milieu (« CHART A SIZES XL-5XL -PART 1 », « Cable
// chart for sizes 2, 3 and 4 ») ou en tête, suivie de ce que montre le diagramme (« Size 3 – back
// panel », « Size 3 cable chart »).
const CHART_WORD = String.raw`(?:charts?|diagram|diagramm|diagrammes?|grilles?|strickschrift|gr[áa]ficos?|esquemas?)`
const CHART_WORD_RE = new RegExp(String.raw`(?<![\p{L}])${CHART_WORD}(?![\p{L}])`, 'iu')
const LINK_WORD = String.raw`(?:for|pour|f(?:ü|u|ue)r|para|la|les|the|die)`
const CHART_PREFIX_RE = new RegExp(String.raw`^((?:\S+\s+){0,6}?\S+?)[\s:,(–—-]+(?:${LINK_WORD}\s+)*(?=${SIZE_WORD}(?![\p{L}]))`, 'iu')
// « Chart for needle size 4 » parle de l'aiguille.
const TOOL_WORD_RE = /(?<![\p{L}])(?:needles?|hooks?|crochet|aiguilles?|nadel\p{L}*|agujas?|ganchillo)$/iu
const PART_SUFFIX_RE = /\s*[-–—]?\s*(?:part|partie|teil|parte|deel)\s*\d{1,2}$/i
const CHART_TAIL_RE = new RegExp(String.raw`\s+${CHART_WORD}(?:\s+\S{1,2})?$`, 'iu')
const TAIL_WORDS = 3 // mots admis entre la taille et « chart » (« Size 3 left front chart »)
const DESCRIPTION_RE = /\s*[–—:]\s*|\s+-\s+|\s*,\s+/gu

export const hasChartWord = (text) => CHART_WORD_RE.test(String(text ?? ''))

// Même réponse que resolveSizeScope, plus `described` : vrai si la portée est en tête et suivie
// d'une description (« Size 3 – back panel »), forme qui n'est un titre de diagramme que si la page
// en porte un (chart-headings.js).
export function resolveChartScope(title, sizeLabels) {
  let text = String(title ?? '').trim().replace(PART_SUFFIX_RE, '').replace(/^\((.*)\)$/, '$1')
  const prefix = CHART_PREFIX_RE.exec(text)
  if (prefix && CHART_WORD_RE.test(prefix[1])) {
    if (TOOL_WORD_RE.test(prefix[1])) return { status: 'none' }
    text = text.slice(prefix[0].length).replace(/\)$/, '')
  } else if (CHART_TAIL_RE.test(text)) {
    text = text.replace(CHART_TAIL_RE, '')
    for (let k = 0, short = text; k < TAIL_WORDS && /\s\p{L}+$/u.test(short); k++) {
      if (resolveSizeScope(short, sizeLabels).status === 'scoped') break
      short = short.replace(/\s+\p{L}+$/u, '')
      if (resolveSizeScope(short, sizeLabels).status === 'scoped') text = short
    }
  }
  const whole = resolveSizeScope(text, sizeLabels)
  if (whole.status !== 'unresolved') return whole
  // La description ne contient ni chiffre ni taille : « S – XL » et « Size 3 – 4 years » restent
  // des listes de tailles, jamais « S » suivi d'une description.
  for (const m of text.matchAll(DESCRIPTION_RE)) {
    const tail = text.slice(m.index + m[0].length)
    if (/\d/.test(tail) || !/\p{L}{3}/u.test(tail) || tail.split(/[\s,]+/).some((tk) => labelIndex(sizeLabels, tk) >= 0)) continue
    const head = resolveSizeScope(text.slice(0, m.index), sizeLabels)
    if (head.status === 'scoped') return { ...head, described: true }
  }
  return whole
}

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
  if (kind === 'diagramme') {
    // Légende sans rangs : pas de garde-fou de débordement. Un titre qui parle de tailles sans
    // qu'on les retrouve laisse le diagramme visible pour toutes, et on le dit.
    const chart = resolveChartScope(text, sizeLabels)
    if (chart.status === 'unresolved') return { warning: 'unresolved' }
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
