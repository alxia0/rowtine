// Cœur PUR : diagrammes réservés à certaines tailles, repérés par leur TITRE. Cas réel : un pull
// donne un diagramme de torsade par groupe de tailles (« Cable chart for sizes 2, 3 / and 4 », titre
// sur deux lignes, deux diagrammes par page) puis un dos et un devant par taille en pages paysage
// (« Size 3 – back panel »). Trois étapes :
//  1. joinSplitChartTitles : recolle un titre coupé au milieu de sa liste de tailles ;
//  2. takeChartPages / insertChartPages : une page « Size 3 – back panel » + diagramme + légende
//     devient UNE section de diagramme, hors de la segmentation ordinaire ;
//  3. matchHeadings : à quel titre appartient chaque image de diagramme.
// Règle d'or, comme size-scope.js : un doute = aucune portée, le diagramme reste visible pour tous.
import { SIZE_WORD, hasChartWord, resolveChartScope } from './size-scope'

const CONJ = String.raw`(?:and|und|et|y|en|e|to|à|bis|&|-|–)`
const TOKEN = String.raw`(?:\d{1,3}|\d?X{0,4}[SL]|M)`
const LIST = String.raw`${TOKEN}(?:\s*(?:,|/|\s${CONJ}\s|[-–])\s*${TOKEN})*`
const OPEN_TITLE_RE = new RegExp(String.raw`(?<![\p{L}])${SIZE_WORD}(?:\s+${LIST})?\s*(,|&|\s${CONJ})?\s*$`, 'iu')
const OR = String.raw`(?:or|ou|oder|o|of)`
const LIST_REST_RE = new RegExp(String.raw`^((?:${CONJ}|${OR})\s+)?${LIST}\s*:?$`, 'iu')
const ENDS_WITH_SIZE_WORD_RE = new RegExp(String.raw`(?<![\p{L}])${SIZE_WORD}\s*$`, 'iu')
// « and 4 (back) », « or 4 » : la liste du titre du dessus continue. Un tiret seul est une puce.
const CONTINUES_RE = new RegExp(String.raw`^(?![-–])(?:${CONJ}|${OR})\s+${TOKEN}(?![\p{L}\d])`, 'iu')
const LINE_STEP = 1.8 // interligne maximal d'un titre sur deux lignes, en corps
const X_TOL = 1 // décalage admis à gauche, en corps
const CENTER_TOL = 2 // et entre les milieux de deux lignes centrées

const lineX = (l) => {
  if (Number.isFinite(l?.x)) return l.x
  const xs = (l?.parts || []).map((p) => p?.x).filter(Number.isFinite)
  return xs.length ? Math.min(...xs) : null
}

// Milieu d'une ligne ; sa largeur n'est pas connue, elle est estimée au nombre de caractères.
const CHAR_WIDTH = 0.55 // en corps
const midX = (l) => lineX(l) + (String(l.text ?? '').trim().length * (l.size || 10) * CHAR_WIDTH) / 2
const aligned = (a, b) => {
  if (lineX(a) == null || lineX(b) == null) return true
  const size = a.size || 10
  return Math.abs(lineX(a) - lineX(b)) <= X_TOL * size || Math.abs(midX(a) - midX(b)) <= CENTER_TOL * size
}

// « CABLE CHART FOR SIZES 2, 3 » puis « AND 4 », même corps, juste dessous, alignés à gauche ou
// centrés. Les lignes n'en font qu'une, à la place de la première. Appelée sur les pages lues, AVANT
// tout : le titre d'une section se retrouve ainsi tel quel dans les pages quand on range les images.
// Une suite reconnue (« and 4 (back) ») mais impossible à recoller marque la ligne `openSizes` : sa
// liste est incomplète, la réserver aux tailles lues cacherait le diagramme à la dernière.
export function joinSplitChartTitles(pages) {
  return (Array.isArray(pages) ? pages : []).map((page) => {
    let out = page
    for (let i = 0; i < out.length - 1; i++) {
      let last = out[i] // dernière ligne recollée
      while (i + 1 < out.length) {
        const a = out[i]
        const b = out[i + 1]
        const text = String(a?.text ?? '').trim()
        const rest = String(b?.text ?? '').trim()
        const open = hasChartWord(text) && OPEN_TITLE_RE.exec(text)
        if (!open) break
        const more = LIST_REST_RE.exec(rest)
        const size = a.size || 10
        const drop = (last.y ?? 0) - (b.y ?? 0)
        // Sans mot de liaison d'un côté ni de l'autre, « 4 » sous le titre est un numéro d'axe.
        const listed = more && (open[1] || more[1] || ENDS_WITH_SIZE_WORD_RE.test(text))
        if (listed && Math.abs(size - (b.size || 10)) <= 0.5 && drop > 0 && drop <= LINE_STEP * size && aligned(last, b)) {
          const joined = { ...a, text: `${text} ${rest}`, ...(a.parts ? { parts: [...a.parts, ...(b.parts || [])] } : {}) }
          out = [...out.slice(0, i), joined, ...out.slice(i + 2)]
          last = b
          continue
        }
        if (CONTINUES_RE.test(rest)) out = [...out.slice(0, i), { ...a, openSizes: true }, ...out.slice(i + 1)]
        break
      }
    }
    return out
  })
}

// Portée du titre porté par une ligne de page.
export const lineScope = (line, sizeLabels) =>
  line?.openSizes ? { status: 'unresolved' } : resolveChartScope(line?.text, sizeLabels)

const LEGEND_LINE_RE = /^\s*=\s*\p{L}/u
const MIN_LEGEND_LINES = 3
const LEGEND_NEAR = 4 // lignes entre un intertitre de légende (« Key to… ») et sa première entrée

const titleShaped = (text) => /^[\p{Lu}\d]/u.test(text) && text.length <= 60 && !/[.;]$/.test(text)
// Titre d'un diagramme, avec ou sans tailles (« Chart B », « Chart for sleeve », « Diagramme de la
// manche ») : toute ligne en forme de titre qui contient le mot. Un titre pris à tort laisse un dessin
// visible pour toutes, avec un avertissement ; un titre manqué en cacherait un. Seuls sont exclus les
// intertitres de légende, les modes d'emploi (« How to read… », « Voir… ») et les en-têtes de chapitre.
// « Chart A with key » nomme un diagramme, « Chart key » non.
const LEGEND_WORD_RE = /(?<![\p{L}])(?<!(?:with|and|&|avec|et|mit|und|con|y)\s)(?:keys?|legends?|légendes?|legenden?|leyendas?|zeichenerklärung|symbols?|symboles?|símbolos?|abbreviations?|abréviations?|abkürzungen|abreviaturas)(?![\p{L}])/iu
const HOW_TO_RE = /^(?:how|read(?:ing)?|follow(?:ing)?|see|work(?:ing)?|repeat|continue|using|use|refer|comment|lire|lecture|suivre|suivez|voir|répéter|répétez|tricoter|tricotez|crocheter|continuer|siehe|lesen|lies|stricken|stricke|häkeln|wiederholen|cómo|leer|lee|ver|véase|seguir|sigue|tejer|teje|repetir)(?![\p{L}])/iu
const CHAPTER_RE = /^(?:charts|diagrammes|grilles|gr[áa]ficos|esquemas)$/i // en-tête de chapitre
export function namesChart(text) {
  const t = String(text ?? '').trim()
  return hasChartWord(t) && titleShaped(t) && !CHAPTER_RE.test(t) && !LEGEND_WORD_RE.test(t) && !HOW_TO_RE.test(t)
}

// Fin du bloc d'un diagramme : le premier titre qui n'introduit pas de légende (« Finishing »), ou
// le titre d'un autre diagramme. Ce qui suit concerne souvent toutes les tailles.
function blockEnd(lines, isTitle) {
  const at = lines.findIndex((l, i) =>
    namesChart(l.text) || (isTitle(l) && !LEGEND_LINE_RE.test(l.text) &&
      !lines.slice(i + 1, i + 1 + LEGEND_NEAR).some((n) => LEGEND_LINE_RE.test(n.text))))
  return at < 0 ? lines : lines.slice(0, at)
}

// Titre « Size 3 – back panel » d'une page de diagramme. La page doit porter un diagramme écrit en
// police de symboles (`zonePages`, index 0..n-1) ou une légende (« = purl… », 3 lignes au moins), et
// aucun rang numéroté : sinon c'est une partie à tricoter, laissée à la segmentation. La légende se
// compte dans `rawPages`, les pages lues : répétée d'un diagramme à l'autre, elle est retirée de
// `pages` avec les pieds de page. Ces titres sont ailleurs pris pour une ligne de mesures ou collés à
// la légende précédente. Le bloc s'arrête à la section suivante (blockEnd) ; un bloc qui donne des
// chiffres pour toutes les tailles (`isForAll`) est refusé. Renvoie les pages sans ces blocs, et les blocs { page, titleLine, lines }.
export function takeChartPages(pages, sizeLabels, { zonePages = new Set(), isRow = () => false, isTitle = () => false, isForAll = () => false, rawPages = pages } = {}) {
  const blocks = []
  const rest = pages.map((page, p) => {
    const heads = page.flatMap((l, i) => (lineScope(l, sizeLabels).described ? [i] : []))
    if (!heads.length) return page
    const legend = (rawPages[p] || []).filter((l) => LEGEND_LINE_RE.test(l.text)).length
    if (!zonePages.has(p) && legend < MIN_LEGEND_LINES) return page
    const taken = new Set()
    heads.forEach((from, k) => {
      const title = page[from]
      const lines = blockEnd(page.slice(from + 1, heads[k + 1] ?? page.length), isTitle)
      if (lines.some((l) => isRow(l.text) || isForAll(l.text) || (l.size || 0) >= (title.size || 0))) return
      blocks.push({ page: p, titleLine: title, lines })
      for (const l of [title, ...lines]) taken.add(l)
    })
    return taken.size ? page.filter((l) => !taken.has(l)) : page
  })
  return { pages: blocks.length ? rest : pages, blocks }
}

// Remet ces blocs parmi les sections, à leur place dans l'ordre des pages puis du haut vers le bas.
export function insertChartPages(sections, blocks) {
  if (!blocks.length) return sections
  const out = [...sections]
  for (const { page, titleLine, lines } of blocks) {
    const at = out.findIndex((s) => (s.page ?? 0) > page || (s.page === page && s.titleLine?.y < titleLine.y))
    const sec = { title: titleLine.text.trim(), kind: 'diagramme', ref: null, intro: false, page, titleLine, lines, keepTitle: true }
    out.splice(at < 0 ? out.length : at, 0, sec)
  }
  return out
}

const ABOVE = 2 // distance admise entre le titre et le haut de l'image, en corps du titre
const ABOVE_MIN = 24 // points
const CSS2PT = 72 / 96
const MIN_SIDE = 100 // px CSS : en deçà, un dessin est un symbole ou un petit tableau

const STARTS_WITH_SIZE_WORD_RE = new RegExp(String.raw`^${SIZE_WORD}(?![\p{L}]).*[–—:-]\s*\p{L}{3}`, 'iu')

// Titres de diagramme lus dans les pages : { page (1..n), x, y, size, title, sizes, id? }.
// `chartSections` ([{ page, y, id }], cf. assemble.js) donne leur section à ceux qui en ont une.
// Sur une page qui a un diagramme par taille, les AUTRES titres de diagramme (sans tailles, ou
// tailles illisibles) y sont aussi, avec `sizes: null` : leur dessin ne doit pas être réservé aux
// tailles du voisin.
export function chartHeadings(pages, sizeLabels, chartSections = []) {
  return pages.flatMap((lines, p) => {
    const heads = (lines || []).flatMap((l) => {
      const text = String(l.text ?? '').trim()
      const own = chartSections.find((c) => c.page === p + 1 && c.y === (l.y ?? 0) && c.title === text)
      const scope = lineScope(l, sizeLabels)
      const scoped = scope.status === 'scoped'
      // Sans section : seul un vrai titre compte, jamais une phrase qui cite un diagramme ni un
      // titre de rangs (« Sizes S and L »).
      const titled = scoped
        ? own || ((scope.described || hasChartWord(text)) && titleShaped(text))
        : namesChart(text) || (scope.status !== 'none' && STARTS_WITH_SIZE_WORD_RE.test(text) && titleShaped(text))
      if (!titled) return []
      return [{ page: p + 1, x: lineX(l), y: l.y ?? 0, size: l.size || 10, title: text, sizes: scoped ? scope.sizes : null, ...(own ? { id: own.id } : {}) }]
    })
    return heads.some((h) => h.sizes) ? heads : []
  })
}

const boxOf = (im) => ({ x0: im.x ?? 0, x1: (im.x ?? 0) + (im.w || 0) * CSS2PT, y0: (im.y ?? 0) - (im.h || 0) * CSS2PT, y1: im.y ?? 0 })
const inside = (h, b) => h.y >= b.y0 && h.y <= b.y1 && (h.x == null || (h.x >= b.x0 - h.size && h.x <= b.x1))
const above = (h, b) => {
  const gap = h.y - b.y1
  return gap > 0 && gap <= Math.max(ABOVE_MIN, ABOVE * h.size)
}

// Étendue horizontale d'un titre (largeur estimée, cf. midX).
const spanOf = (h) => (h.x == null ? { x0: -Infinity, x1: Infinity } : { x0: h.x, x1: h.x + h.title.length * h.size * CHAR_WIDTH })
const overlap = (a, b) => a.x0 <= b.x1 && b.x0 <= a.x1
const mid = (s) => (Number.isFinite(s.x0) ? (s.x0 + s.x1) / 2 : null)

// Titres placés juste au-dessus d'une image, à sa verticale : celui dont le milieu est le plus près
// du sien. Deux titres l'un sous l'autre : le plus bas. Renvoie plusieurs titres quand l'image
// s'étend sous des titres côte à côte de tailles différentes : elle porte leurs deux diagrammes.
function titlesAbove(heads, box) {
  const list = heads.filter((h) => above(h, box) && overlap(spanOf(h), box))
  if (list.length < 2) return list
  const center = (box.x0 + box.x1) / 2
  const away = (h) => Math.abs((mid(spanOf(h)) ?? center) - center)
  const nearest = [...list].sort((a, b) => away(a) - away(b))[0]
  const otherLine = (h) => Math.abs(h.y - nearest.y) >= nearest.size / 2
  const best = list.filter((h) => h === nearest || (otherLine(h) && overlap(spanOf(h), spanOf(nearest)))).sort((a, b) => a.y - b.y)[0]
  const rivals = list.filter((h) => !otherLine(h) && h !== nearest && scopeKey(h) !== scopeKey(best) &&
    mid(spanOf(h)) >= box.x0 && mid(spanOf(h)) <= box.x1)
  return [best, ...rivals]
}
const scopeKey = (h) => h.sizes?.join('|') ?? ''
const isChartImage = (im) => im.kind !== 'reference' || !!im.symbolFont

// Rattache chaque image de diagramme à son titre. Titre DANS l'image, ou juste au-dessus (grille, ou
// image collée au titre) ; une région dessinée non classée grille n'est retenue que si elle contient
// son titre.
// Renvoie { matches: [{ image, heading }], ambiguous: [{ image, titles }] } : une image qui porte
// des titres de tailles différentes, ou un titre sans tailles à côté d'un titre par tailles, n'est
// attribuée à aucun. Celle d'un titre sans tailles suit le rangement ordinaire.
export function matchHeadings(images, headings) {
  const matches = []
  const ambiguous = []
  // Une même image posée plusieurs fois porte souvent TOUS les diagrammes, rognée autrement à chaque
  // page : l'attribuer à un titre la cacherait aux tailles des autres. Sans objet pour une région
  // (`pageW`), découpée dans le rendu de la page : ce qu'on y voit est ce qu'elle porte.
  const uses = new Map()
  for (const im of images || []) if (im?.src && !im.pageW) uses.set(im.src, (uses.get(im.src) || 0) + 1)
  const list = (images || []).filter((im) => im?.src && !im.repeated && !(uses.get(im.src) > 1) && (im.page || 1) > 1 &&
    (im.kind === 'grid' || (im.w >= MIN_SIDE && im.h >= MIN_SIDE)))
  for (const page of new Set(headings.map((h) => h.page))) {
    const heads = headings.filter((h) => h.page === page)
    const onPage = list.filter((im) => im.page === page).sort((a, b) => (b.y ?? 0) - (a.y ?? 0))
    // Grille posée au-dessus du premier titre : la page met peut-être ses titres SOUS les
    // diagrammes, « le titre du dessus » serait alors celui du voisin.
    const top = Math.max(...heads.map((h) => h.y))
    const titlesBelow = onPage.some((im) => isChartImage(im) && boxOf(im).y0 > top)
    // La grille encadrante (`anchorY`, reconcileFramedCharts) se lit aussi par l'image qu'elle
    // remplace : elle en déborde, et peut prendre au passage le titre du diagramme voisin.
    const originals = onPage.map((im) => (im.anchorY != null && im.framedBy ? { ...im.framedBy, page } : im))
    const originalsBelow = originals.some((im) => isChartImage(im) && boxOf(im).y0 > top)
    const titlesOf = (image, below) => {
      const box = boxOf(image)
      // Le titre lu dans le texte ne fait pas partie d'une image simple : il est au-dessus d'elle.
      const within = image.kind ? heads.filter((h) => inside(h, box)) : []
      return !within.length && isChartImage(image) && !below ? titlesAbove(heads, box) : within
    }
    for (const [i, image] of onPage.entries()) {
      let found = titlesOf(image, titlesBelow)
      if (originals[i] !== image) {
        const own = titlesOf(originals[i], originalsBelow)
        const all = [...new Set([...found, ...own])]
        // Les deux boîtes ne désignent pas les mêmes titres : aucun n'est sûr, le diagramme reste
        // visible pour toutes les tailles.
        if ((all.length !== found.length || all.length !== own.length) && all.some((h) => h.sizes)) {
          ambiguous.push({ image, titles: all.sort((a, b) => b.y - a.y || (a.x ?? 0) - (b.x ?? 0)).map((h) => h.title) })
          continue
        }
      }
      if (new Set(found.map(scopeKey)).size > 1) {
        ambiguous.push({ image, titles: found.sort((a, b) => b.y - a.y || (a.x ?? 0) - (b.x ?? 0)).map((h) => h.title) })
      } else if (found[0]?.sizes) matches.push({ image, heading: found[0] })
    }
  }
  return { matches, ambiguous }
}
