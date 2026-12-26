// Cœur PUR : une section de diagramme par zone de police de symboles.
// Cas réel : Creamohne p5 à p7. Chaque page porte plusieurs diagrammes écrits en police de
// symboles, titre SOUS le diagramme (p5 : « Chart-E », « Chart-D », « Chart-D left »,
// « Chart-D right »). L'extraction en tire une seule zone par page (symbol-font.js), rendue en
// une image. Sans ce regroupement, les titres deviennent des sections vides sauvées en notes
// `**Chart-E**` et l'image tombe sous le titre le plus proche. Ici, la zone devient UNE section
// `diagramme` titrée par les titres de diagramme lus dans sa boîte ou juste sous elle (à défaut,
// juste au-dessus : Knits-to-Wear, titre au-dessus du diagramme), joints par « · » ; les lignes
// de ces titres (« junction to Chart D ») en sont les notes. Une zone sans aucun titre de
// diagramme ne crée pas de section : son image suit les règles habituelles (associate.js). Une
// page sans zone n'est pas touchée.

import { resolveChartScope } from './size-scope'

export const ZONE_TITLE_SEP = ' · '
// Dessous de la boîte admis, en multiple du corps de la ligne : Creamohne place ses titres 7 à
// 8 pt sous la boîte (corps 10) ; le pied de page « Copyright … », 70 pt plus bas, reste dehors.
const BELOW_FACTOR = 2
const DEFAULT_SIZE = 10

// Abscisse gauche d'une ligne, si connue (lignes réelles : `x` ou ses morceaux `parts`).
function lineX(l) {
  if (Number.isFinite(l?.x)) return l.x
  const xs = (l?.parts || []).map((p) => p?.x).filter(Number.isFinite)
  return xs.length ? Math.min(...xs) : null
}

// Vrai si la ligne tombe dans la boîte de la zone ou juste sous elle (même page vérifiée par
// l'appelant). Abscisse vérifiée seulement si elle est connue.
export function inZoneBand(line, zone) {
  const y = line?.y
  if (!Number.isFinite(y)) return false
  const below = BELOW_FACTOR * (line.size || DEFAULT_SIZE)
  if (y > zone.y1 || y < zone.y0 - below) return false
  const x = lineX(line)
  return x == null || (x >= zone.x0 - below && x <= zone.x1)
}

// Vrai si la ligne est juste AU-DESSUS du haut de la boîte, avec la même tolérance que dessous
// (Knits-to-Wear : « CHART A3 PART 1 » au-dessus de son diagramme).
export function aboveZone(line, zone) {
  const y = line?.y
  if (!Number.isFinite(y)) return false
  const tol = BELOW_FACTOR * (line.size || DEFAULT_SIZE)
  if (y <= zone.y1 || y > zone.y1 + tol) return false
  const x = lineX(line)
  return x == null || (x >= zone.x0 - tol && x <= zone.x1)
}

// `sections` : sortie de segmentSections, dont les lignes des pages de zone portent `zonePage`
// (index de page, 0..n-1, posé par l'appelant). `zones` : [{ page (0..n-1), x0, y0, x1, y1 }],
// une par page. Renvoie une NOUVELLE liste de sections ; chaque section de zone porte
// `symbolZone: { page (0..n-1), titles }` et `keepTitle` (elle reste même sans ligne : l'image
// de la zone y sera rangée). Titres réservés à des tailles DIFFÉRENTES (`sizeLabels`) : pas de
// regroupement, chaque diagramme garde sa section et ses tailles (chart-headings.js).
export function groupSymbolZoneSections(sections, zones, { sizeLabels = [] } = {}) {
  const byPage = new Map()
  for (const z of zones || []) if (z && Number.isInteger(z.page) && !byPage.has(z.page)) byPage.set(z.page, z)
  if (!byPage.size) return sections

  // Titres de diagramme absorbés : section de diagramme (pas référence, pas bruit) dont la
  // ligne de titre est sur la page de zone, dans la bande ; à défaut, juste au-dessus.
  const isChartTitle = (sec) => !(sec.ref || sec.noise || sec.intro || sec.kind !== 'diagramme' || !sec.titleLine)
  const absorbedBy = new Map() // section -> page de zone
  for (const [page, z] of byPage) {
    const onPage = sections.filter((sec) => isChartTitle(sec) && sec.page === page)
    let picked = onPage.filter((sec) => inZoneBand(sec.titleLine, z))
    if (!picked.length) picked = onPage.filter((sec) => aboveZone(sec.titleLine, z))
    const scopes = picked.map((sec) => resolveChartScope(sec.title, sizeLabels)).map((s) => s.sizes?.join('|') ?? '')
    if (new Set(scopes).size > 1) continue
    for (const sec of picked) absorbedBy.set(sec, page)
  }

  const zoneSecs = new Map()
  for (const [page] of [...byPage].sort((a, b) => a[0] - b[0])) {
    const titles = sections.filter((s) => absorbedBy.get(s) === page).map((s) => String(s.title || '').trim()).filter(Boolean)
    if (!titles.length) continue // aucun titre : pas de section, comportement actuel
    zoneSecs.set(page, {
      title: titles.join(ZONE_TITLE_SEP),
      kind: 'diagramme',
      ref: null,
      intro: false,
      page,
      titleLine: null,
      lines: [],
      keepTitle: true,
      symbolZone: { page, titles },
    })
  }

  // Lignes d'une section absorbée : dans la bande d'une page de zone → notes de cette zone
  // (Creamohne p6 : « junction to Chart D » suit le titre « Chart-D right » de la p5) ; sinon →
  // zone de la page de son titre (jamais perdues). Les lignes des autres sections ne bougent pas :
  // la boîte peut couvrir toute la page, texte du patron compris (texture-twist-shawl-da p5, une
  // légende en police de symboles à droite, des rangs « Row 1: … » à gauche).
  const out = []
  const placed = new Set()
  for (const sec of sections) {
    const own = absorbedBy.get(sec)
    if (own == null) {
      out.push(sec)
      continue
    }
    for (const l of sec.lines) {
      if (l === sec.titleLine) continue
      const z = l.zonePage != null ? byPage.get(l.zonePage) : null
      zoneSecs.get(z && zoneSecs.has(z.page) && inZoneBand(l, z) ? z.page : own).lines.push(l)
    }
    // La section de zone prend la place de la PREMIÈRE section absorbée de sa page : les lignes
    // des sections absorbées suivantes y sont rassemblées, dans l'ordre des sections, même si une
    // section non absorbée s'intercale entre elles (elle reste, elle, à sa place).
    if (!placed.has(own)) {
      placed.add(own)
      out.push(zoneSecs.get(own))
    }
  }

  // Les lignes de chaque zone gardent l'ordre des sections, qui est l'ordre de lecture.
  return out
}
