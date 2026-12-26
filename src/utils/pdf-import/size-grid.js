// Tableau de mesures par taille lu par GÉOMÉTRIE (cas réel). La lecture en deux
// colonnes coupe ce tableau en deux blocs (libellés et tailles 1 à 4, puis tailles 5 à 7) et mélange
// l'ordre des cellules (« circumference 130 cm 140 cm 150 cm 120 cm ») : le lecteur par lignes de
// reference.js ne peut plus rien en tirer sans attribuer une valeur à la mauvaise taille. Les cellules
// gardent pourtant leur abscisse (`parts[].x`) et leur hauteur (`y`) : on les rapproche de l'en-tête.
// Même place dans le moteur que readColumnGlossary (glossary-columns.js) : une pré-lecture, dont les
// rangées rejoignent le tableau des tailles d'extractReference.
//
// Volontairement strict : une rangée incomplète, un libellé absent, des unités mélangées ou un texte
// étranger au tableau font renoncer au tableau ENTIER (ses lignes restent telles quelles). Un
// tableau que la lecture par lignes voit déjà dans l'ordre n'est pas touché. Module pur.

const HEADER_Y_TOL = 3 // cellules d'un même en-tête (pt)
const ROW_Y_TOL = 5 // valeurs d'une même rangée (cas réel, manches : 4,1 pt d'écart entre cellules)
const LABEL_PITCH = 1.5 // interligne maximal d'un libellé sur plusieurs lignes, en fois le corps
const MAX_ROW_GAP = 45 // au-delà, ce qui suit n'est plus le tableau
const CAPTION_GAP = 40 // distance maximale de la légende d'unité au-dessus de l'en-tête
const MIN_SIZES = 3
const AVG_CHAR = 0.42 // largeur moyenne d'un caractère, en fois le corps (repère une ligne de prose)
const WIDE_CHAR = 0.55 // largeur haute d'un caractère : fin estimée d'un morceau
const CELL_GAP = 0.8 // blanc minimal entre deux cellules, en fois le corps

const FRACTION = '¼½¾⅓⅔⅛⅜⅝⅞'
const NUMBER = String.raw`\d+(?:[.,]\d+)?[${FRACTION}]?`
const VALUE_RE = new RegExp(String.raw`^\(?(${NUMBER}(?:\s*[-–]\s*${NUMBER})?)\s*(cm|mm|in|inch(?:es)?|[”"″])?\)?$`, 'i')
const LETTER_SIZE_RE = /^(?:([2-6])?(X{0,3})([SML]))$/i
// Légende d'unité au-dessus du tableau (« Measurements in centimetres: »), fr/en/es/de.
const CAPTION_RE =
  /^(?:(?:finished )?measurements?|sizes?|mesures?|tailles?|medidas?|tallas?|ma(?:ß|ss)e|abmessungen|gr(?:ö|oe)(?:ß|ss)en)\s+(?:in|en)\s+(?:centimet(?:re|er)s?|centim[èe]tres?|cent[íi]metros?|zentimetern?|cm|inch(?:es)?|pouces?|pulgadas?|zoll)\s*:?$/i
const SIZE_WORD_CELL_RE = /^(?:sizes?|tailles?|tallas?|gr(?:ö|oe)(?:ß|ss)en?)\s*:?$/i

const bare = (t) => t.replace(/^\((.*)\)$/, '$1').trim()
const unitOf = (u) => (!u ? '' : /^(?:cm|mm)$/i.test(u) ? u.toLowerCase() : 'in')
// « 60 – 80 cm » → « 60-80 » (l'unité passe dans le libellé), « 51¼” » → « 51¼” » (marque gardée).
const valueText = ([, value, unit]) => value.replace(/\s+/g, '').replace('–', '-') + (/^[”"″]$/.test(unit || '') ? unit : '')
const norm = (t) => t.toLowerCase().replace(/\s+/g, ' ').trim()

// Une cellule = un bloc de morceaux non séparés (`x: null` = saut de cellule posé par itemsToLines).
// Ce saut manque quand un blanc imprimé remplit une partie du vide (« 140 cm », blanc, « 150 cm ») :
// on coupe aussi quand le morceau commence nettement après la fin estimée du précédent.
function cellsOf(page) {
  const cells = []
  for (const line of page) {
    let cur = null
    const close = () => {
      if (cur && cur.text.trim()) cells.push({ ...cur, text: cur.text.replace(/\s+/g, ' ').trim() })
      cur = null
    }
    const size = line.size || 10
    let end = 0
    for (const p of line.parts || []) {
      const blank = !String(p.text).trim()
      if (p.x === null || p.x === undefined || (cur && !blank && p.x > end + CELL_GAP * size)) close()
      if (p.x === null || p.x === undefined) continue
      if (cur) cur.text += p.text
      else if (!blank) cur = { x: p.x, y: line.y ?? 0, size, text: p.text, line }
      if (!blank) end = p.x + p.text.trimEnd().length * size * WIDE_CHAR
    }
    close()
  }
  return cells
}

// Rang d'une taille en lettres (XS < S < M < L < XL < 2XL…), null sinon.
function letterRank(t) {
  const m = LETTER_SIZE_RE.exec(t)
  if (!m) return null
  const base = { S: 0, M: 1, L: 2 }[m[3].toUpperCase()]
  if (base === 1) return m[1] || m[2] ? null : 1
  const xs = m[1] ? (m[2] ? Number(m[1]) : null) : m[2].length
  if (xs === null) return null
  return base === 0 ? -xs : 2 + xs
}

// En-tête : « 1 … n » complet ou tailles en lettres croissantes, une cellule par taille.
function headerLabels(cells) {
  if (cells.length < MIN_SIZES) return null
  const texts = cells.map((c) => bare(c.text))
  if (texts.every((t, i) => t === String(i + 1))) return texts
  const ranks = texts.map(letterRank)
  if (ranks.every((r, i) => r !== null && (i === 0 || r > ranks[i - 1]))) return texts
  return null
}

function findHeaders(cells) {
  const tokens = cells.filter((c) => /^\d{1,2}$/.test(bare(c.text)) || letterRank(bare(c.text)) !== null)
  const headers = []
  const used = new Set()
  for (const c of [...tokens].sort((a, b) => b.y - a.y)) {
    if (used.has(c)) continue
    const row = tokens.filter((d) => !used.has(d) && Math.abs(d.y - c.y) <= HEADER_Y_TOL).sort((a, b) => a.x - b.x)
    row.forEach((d) => used.add(d))
    const labels = headerLabels(row)
    if (labels) headers.push({ y: c.y, cells: row, labels })
  }
  return headers
}

// Les cellules d'une rangée sortent-elles dans le désordre, ou de plusieurs lignes ?
const isScattered = (row) => {
  if (new Set(row.map((c) => c.line)).size > 1) return true
  const order = row[0].line.parts.filter((p) => row.some((c) => c.x === p.x)).map((p) => p.x)
  return order.some((x, i) => i > 0 && x < order[i - 1])
}

// Lit le tableau sous `header` ; `floor` = hauteur de l'en-tête suivant. Rend null (pas un tableau de
// mesures), { unread, lines } (tableau reconnu mais pas sûr) ou { labels, rows, unit, lines }.
function readTable(header, cells, floor) {
  const xs = header.cells.map((c) => c.x)
  const tol = Math.min(...xs.slice(1).map((x, i) => x - xs[i])) / 2
  const column = (c) => {
    const i = xs.reduce((best, x, k) => (Math.abs(x - c.x) < Math.abs(xs[best] - c.x) ? k : best), 0)
    return Math.abs(xs[i] - c.x) < tol ? i : -1
  }
  const below = cells.filter((c) => c.y < header.y - HEADER_Y_TOL && c.y > floor).sort((a, b) => b.y - a.y || a.x - b.x)
  const isLabelCell = (c) => c.x < xs[0] - 3 && column(c) < 0
  // Ligne de prose sous le tableau : part de la marge et passe sous les colonnes.
  const prose = below.find((c) => isLabelCell(c) && c.x + c.text.length * c.size * AVG_CHAR > xs[1])
  const zone = below.filter((c) => !prose || c.y > prose.y + HEADER_Y_TOL)

  const anchors = []
  for (const c of zone) {
    if (isLabelCell(c) || !VALUE_RE.test(c.text)) continue
    const last = anchors[anchors.length - 1]
    if (last && last.y - c.y <= ROW_Y_TOL) { last.cells.push(c); continue }
    if ((last ? last.y : header.y) - c.y > MAX_ROW_GAP) break
    anchors.push({ y: c.y, cells: [c] })
  }
  if (!anchors.length) return null
  const unread = () => ({ unread: true, lines: new Set([...header.cells, ...anchors.flatMap((a) => a.cells)].map((c) => c.line)) })
  const units = anchors.map((a) => new Set(a.cells.map((c) => unitOf(VALUE_RE.exec(c.text)[2])).filter(Boolean)))
  // Sans aucune unité, des nombres sous « 1 2 3 » sont l'axe d'une grille, pas des mesures.
  if (!units.some((u) => u.size)) return null
  if (units.some((u) => u.size > 1) || new Set(units.flatMap((u) => [...u])).size > 1) return unread()

  const used = new Set(header.cells)
  const rows = []
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i]
    const byColumn = Array(xs.length).fill(null)
    // Cellule fusionnée, centrée sous un nombre PAIR de tailles : la même valeur pour toutes
    // (Finisterre, « Bord-côtes du col 3.5 cm »). Nombre impair : la valeur peut n'être que celle de
    // la taille du milieu, on ne devine pas.
    const middle = (xs[0] + xs[xs.length - 1]) / 2
    const merged =
      a.cells.length === 1 && anchors.length > 1 && xs.length % 2 === 0 && Math.abs(a.cells[0].x - middle) < tol / 2
    if (merged) byColumn.fill(a.cells[0])
    else for (const c of a.cells) {
      const k = column(c)
      if (k < 0 || byColumn[k]) return unread()
      byColumn[k] = c
    }
    if (byColumn.some((c) => !c)) return unread()
    // Bande de la rangée : à mi-chemin de ses voisines ; sous la dernière, les lignes de libellé qui
    // s'enchaînent à l'interligne simple.
    const top = i === 0 ? header.y - HEADER_Y_TOL : (anchors[i - 1].y + a.y) / 2
    let bottom = a.y - ROW_Y_TOL
    if (i + 1 < anchors.length) bottom = (a.y + anchors[i + 1].y) / 2
    else for (const c of zone) if (isLabelCell(c) && c.y < bottom && bottom - c.y <= LABEL_PITCH * c.size) bottom = c.y
    const band = zone.filter((c) => c.y <= top && c.y >= bottom)
    const labelCells = band.filter(isLabelCell)
    // « approx. » répété au-dessus de chaque valeur : il qualifie toute la rangée.
    const extra = band.filter((c) => !isLabelCell(c) && !a.cells.includes(c))
    const qualifier = extra.length ? bare(extra[0].text) : ''
    if (extra.length && (extra.length !== xs.length || extra.some((c) => /\d/.test(c.text) || norm(bare(c.text)) !== norm(qualifier)))) return unread()
    const label = labelCells.map((c) => c.text).join(' ').replace(/[\s:]+$/, '')
    if (!/\p{L}/u.test(label)) return unread()
    const unit = [...units[i]][0] || ''
    rows.push({
      label: [label, qualifier, unit].filter(Boolean).join(', '),
      values: byColumn.map((c) => valueText(VALUE_RE.exec(c.text))),
      key: norm(label),
      cells: byColumn,
    })
    for (const c of [...a.cells, ...labelCells, ...extra]) used.add(c)
  }
  // Mot de taille devant l'en-tête, légende d'unité au-dessus.
  const corner = cells.filter((c) => Math.abs(c.y - header.y) <= HEADER_Y_TOL && SIZE_WORD_CELL_RE.test(c.text))
  const caption = cells.filter((c) => c.y > header.y && c.y - header.y <= CAPTION_GAP && CAPTION_RE.test(c.text))
  for (const c of [...corner, ...caption]) used.add(c)
  const lines = new Set([...used].map((c) => c.line))
  // Une ligne qui porte aussi autre chose ne peut pas partir avec le tableau.
  if (cells.some((c) => lines.has(c.line) && !used.has(c))) return unread()
  const scattered = isScattered(header.cells) || rows.some((r) => isScattered([...new Set(r.cells)]))
  return { labels: header.labels, rows, unit: [...units.find((u) => u.size)][0], lines, scattered, named: corner.length + caption.length > 0 }
}

// `pages` → { tables: [{ page, labels, named, rows: [{ label, values }], lines }], unreadPages: [1..n], lines }.
// Les mêmes mesures données en cm puis en pouces font deux tableaux, tous les deux rendus : rien n'est
// écarté. Un tableau dans l'ordre est rendu aussi quand celui qui le répète dans une autre unité l'est.
// `named` : un mot de taille ou une légende de mesures désigne le tableau. `lines` : lignes de tous ces
// tableaux, lus ou non.
export function readSizeGrids(pages) {
  const tables = []
  const unreadPages = []
  const lines = new Set()
  ;(pages || []).forEach((page, p) => {
    const cells = cellsOf(page)
    const headers = findHeaders(cells)
    const found = []
    headers.forEach((h, i) => {
      const t = readTable(h, cells, headers[i + 1] ? headers[i + 1].y + HEADER_Y_TOL : -Infinity)
      if (!t) return
      t.lines.forEach((l) => lines.add(l))
      if (!t.unread) found.push(t)
      else if (!unreadPages.includes(p + 1)) unreadPages.push(p + 1)
    })
    const signature = (t) => JSON.stringify([t.labels, t.rows.map((r) => r.key)])
    for (const t of found) {
      if (!found.some((o) => o.scattered && signature(o) === signature(t))) continue
      tables.push({ page: p, labels: t.labels, named: t.named, lines: t.lines, rows: t.rows.map(({ label, values }) => ({ label, values })) })
    }
  })
  return { tables, unreadPages, lines }
}
