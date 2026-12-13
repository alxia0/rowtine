// Découpage d'une page en blocs de lecture (coupes XY) pour les pages que le moteur lit en trois colonnes
// ou plus (lignes `multiCol`, import en pause) : chaque bloc est relu seul par `itemsToLines`.
// Comportement de référence : la spécification du découpage en blocs des pages à colonnes (§5.2, annexe A).
import { itemsToLines } from './lines.js'

// Réglages de la spec §5.2 (ajustés sur les patrons multicolonnes mesurés).
const GOUTTIERE_MIN = 5 // largeur minimale (pt) d'un couloir vertical vide
const LARGEUR_COLONNE_MIN = 60 // texte minimal (pt) de chaque côté d'une gouttière
const COUPE_HORIZONTALE = 0.9 // couloir horizontal vide minimal, en fois le corps médian
const LONGUEUR_RANGEE_MIN = 12 // longueur médiane minimale d'une rangée de prose (caractères)
const PART_TABULAIRE_MAX = 0.5 // part maximale de rangées « tabulaires » dans de la prose
const TOLERANCE_RANGEE = 2.5 // écart vertical (pt) en deçà duquel deux fragments sont de la même rangée
const PROFONDEUR_MAX = 12 // profondeur maximale de redécoupage récursif
const FRAGMENTS_MIN = 8 // en dessous, pas de découpage
const ECART_SUITE = 2 // une suite de colonne commence à 2 corps au plus sous le bas du groupe
const TITRE_RAPPORT = 1.2 // une première rangée plus grande que 1,2 corps est un titre
const LETTRES_TITRE_MIN = 4 // un titre en capitales compte au moins 4 lettres

// Boîte d'un fragment : de 0,2 corps sous la ligne de base à 0,8 au-dessus. Sans largeur, 0 ; sans hauteur,
// l'échelle verticale de la matrice, puis 0.
const BAS_BOITE = 0.2
const HAUT_BOITE = 0.8

// Fragment sans lettre ni chiffre à lire : vide, espaces ou caractères de contrôle seuls (ornement typographique).
const INUTILE = /^[\p{C}\s]*$/u
// Rangée « numérique » : chiffres, séparateurs et unités de mesure courantes (le demi-cadratin de la classe est voulu).
const NUM = /^[\s\d.,()\-–/×x%cm]*$/i
const JETON_COURT = 4 // une rangée de jetons d'au plus 4 caractères (« S M L XL ») est tabulaire

const boite = (it) => {
  const x = it.transform?.[4] ?? 0
  const y = it.transform?.[5] ?? 0
  const h = it.height || Math.abs(it.transform?.[3] ?? 0) || 0
  return { x0: x, x1: x + (it.width || 0), y0: y - BAS_BOITE * h, y1: y + HAUT_BOITE * h, h, y }
}

const mediane = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[s.length >> 1] : 0
}

const tabulaire = (t) => NUM.test(t) || t.split(/\s+/).filter(Boolean).every((m) => m.length <= JETON_COURT)

// Couloirs vides entre des intervalles [a, b] (dont l'union laisse des trous).
function trous(intervalles) {
  const tries = [...intervalles].sort((p, q) => p[0] - q[0])
  const out = []
  let fin = -Infinity
  for (const [a, b] of tries) {
    if (fin > -Infinity && a > fin) out.push({ a: fin, b: a })
    fin = Math.max(fin, b)
  }
  return out
}

const largeur = (els) => Math.max(...els.map((e) => e.b.x1)) - Math.min(...els.map((e) => e.b.x0))

// Les fragments d'un côté ressemblent-ils à de la prose (et non à un tableau) ?
function estProse(els) {
  const rangees = []
  for (const e of [...els].sort((p, q) => q.b.y - p.b.y || p.b.x0 - q.b.x0)) {
    const r = rangees[rangees.length - 1]
    if (r && Math.abs(r.y - e.b.y) <= TOLERANCE_RANGEE) r.t += ' ' + e.t
    else rangees.push({ y: e.b.y, t: e.t })
  }
  return mediane(rangees.map((r) => r.t.length)) >= LONGUEUR_RANGEE_MIN
    && rangees.filter((r) => tabulaire(r.t)).length / rangees.length <= PART_TABULAIRE_MAX
}

// Gouttières d'un ensemble de fragments : couloirs verticaux vides avec de la prose de chaque côté.
function gouttieres(els) {
  const res = []
  for (const t of trous(els.map((e) => [e.b.x0, e.b.x1]))) {
    if (t.b - t.a < GOUTTIERE_MIN) continue
    const mid = (t.a + t.b) / 2
    const gauche = els.filter((e) => e.b.x1 <= mid)
    const droite = els.filter((e) => e.b.x0 >= mid)
    if (!gauche.length || !droite.length) continue
    if (largeur(gauche) < LARGEUR_COLONNE_MIN || largeur(droite) < LARGEUR_COLONNE_MIN) continue
    if (!estProse(gauche) || !estProse(droite)) continue
    res.push({ mid, a: t.a, b: t.b })
  }
  return res
}

// Coupe la page par chaque couloir horizontal vide d'au moins 0,9 corps médian, de haut en bas.
function bandes(els) {
  const corps = mediane(els.map((e) => e.b.h)) || 10
  const ts = trous(els.map((e) => [e.b.y0, e.b.y1])).filter((t) => t.b - t.a >= COUPE_HORIZONTALE * corps)
  if (!ts.length) return [els]
  const coupes = ts.map((t) => (t.a + t.b) / 2).sort((a, b) => b - a)
  const out = Array.from({ length: coupes.length + 1 }, () => [])
  for (const e of els) {
    let k = 0
    while (k < coupes.length && e.b.y < coupes[k]) k++
    out[k].push(e)
  }
  return out.filter((b) => b.length)
}

// La première rangée de la bande est-elle un titre ? Plus grande que 1,2 corps, ou tout en capitales (4 lettres au moins).
function estTitre(els, corps) {
  const haut = Math.max(...els.map((e) => e.b.y))
  const rangee = els.filter((e) => Math.abs(e.b.y - haut) <= TOLERANCE_RANGEE)
  const lettres = rangee.map((e) => e.t).join(' ').replace(/[^\p{L}]/gu, '')
  return Math.max(...rangee.map((e) => e.b.h)) > TITRE_RAPPORT * corps
    || (lettres.length >= LETTRES_TITRE_MIN && lettres === lettres.toUpperCase())
}

// Regroupe les bandes consécutives : deux bandes sans gouttière, ou dont les gouttières tombent à moins de
// TOLERANCE_GOUTTIERES l'une de l'autre, ne forment qu'un groupe. Une bande sans gouttière tenue d'un seul côté
// de la gouttière du groupe précédent en est la suite de colonne (drapeau `suite`) à trois gardes : proche
// (ECART_SUITE corps), pas un titre, et un couloir d'au moins GOUTTIERE_MIN restant à l'endroit de la gouttière.
const TOLERANCE_GOUTTIERES = 15
function grouper(bs, corps) {
  const groupes = []
  for (const b of bs) {
    const der = groupes[groupes.length - 1]
    if (der && !der.gs.length && !b.gs.length) {
      der.els.push(...b.els)
      continue
    }
    const g = der && der.gs.length && b.gs.length
      ? der.gs.find((x) => b.gs.some((h) => Math.abs(x.mid - h.mid) <= TOLERANCE_GOUTTIERES))
      : null
    if (g) {
      der.els.push(...b.els)
      der.gs = [g]
      continue
    }
    if (der && der.gs.length && !b.gs.length && !estTitre(b.els, corps)) {
      const x0 = Math.min(...b.els.map((e) => e.b.x0))
      const x1 = Math.max(...b.els.map((e) => e.b.x1))
      const bas = Math.min(...der.els.map((e) => e.b.y0))
      const haut = Math.max(...b.els.map((e) => e.b.y1))
      let g2 = bas - haut > ECART_SUITE * corps ? null : der.gs.find((x) => x1 <= x.b - 0.5 || x0 >= x.a + 0.5)
      if (g2 && !trous([...der.els, ...b.els].map((e) => [e.b.x0, e.b.x1])).some((t) => t.b - t.a >= GOUTTIERE_MIN && t.a < g2.b && t.b > g2.a)) g2 = null
      if (g2) {
        der.els.push(...b.els)
        der.gs = [g2]
        der.suite = true
        continue
      }
    }
    groupes.push({ els: [...b.els], gs: b.gs })
  }
  return groupes
}

// Blocs dans l'ordre de lecture : groupes de haut en bas, colonne gauche avant la droite dans un groupe.
function decouper(els, prof = 0) {
  if (els.length < 2 || prof > PROFONDEUR_MAX) return [els]
  const corps = mediane(els.map((e) => e.b.h)) || 10
  const groupes = grouper(bandes(els).map((b) => ({ els: b, gs: gouttieres(b) })), corps)
  const out = []
  for (const gr of groupes) {
    // Première gouttière valide sur le groupe entier, recoupant celle des bandes s'il y en a.
    const valides = gouttieres(gr.els).filter((g) => !gr.gs.length || gr.gs.some((h) => g.a < h.b && g.b > h.a))
    if (!valides.length && gr.suite) {
      // Groupe allongé d'une suite : il garde sa gouttière même si la suite n'est pas de la prose (chiffres d'une
      // grille), le premier couloir vide d'au moins GOUTTIERE_MIN qui recoupe la sienne suffit.
      const t = trous(gr.els.map((e) => [e.b.x0, e.b.x1])).find((c) => c.b - c.a >= GOUTTIERE_MIN && gr.gs.some((h) => c.a < h.b && c.b > h.a))
      if (t) valides.push({ mid: (t.a + t.b) / 2, a: t.a, b: t.b })
    }
    if (!valides.length) {
      // Une page qui ne se coupe pas reste un bloc ; sinon on redécoupe le groupe seul.
      if (gr.els.length === els.length && groupes.length === 1) out.push(gr.els)
      else out.push(...decouper(gr.els, prof + 1))
      continue
    }
    const g = valides[0].mid
    const gauche = gr.els.filter((e) => (e.b.x0 + e.b.x1) / 2 < g)
    const droite = gr.els.filter((e) => (e.b.x0 + e.b.x1) / 2 >= g)
    out.push(...decouper(gauche, prof + 1), ...decouper(droite, prof + 1))
  }
  return out
}

// Fragments utiles (en éléments géométriques) et fragments inutiles (vides, espaces, ornements).
function separer(items) {
  const els = []
  const inutiles = []
  for (const it of items || []) {
    if (!it.str || INUTILE.test(it.str)) inutiles.push(it)
    else els.push({ it, b: boite(it), t: it.str.trim() })
  }
  return { els, inutiles }
}

// Blocs de fragments, les fragments inutiles rattachés au bloc le plus proche (4·|Δy| + |x1 - x0| minimal).
// null si la page compte moins de FRAGMENTS_MIN fragments utiles.
function blocsComplets(items) {
  const { els, inutiles } = separer(items)
  if (els.length < FRAGMENTS_MIN) return null
  const blocs = decouper(els)
  const parBloc = blocs.map((b) => b.map((e) => e.it))
  for (const it of inutiles) {
    const b = boite(it)
    let meilleur = 0
    let dist = Infinity
    blocs.forEach((bloc, k) => bloc.forEach((e) => {
      const d = Math.abs(e.b.y - b.y) * 4 + Math.abs(e.b.x1 - b.x0)
      if (d < dist) { dist = d; meilleur = k }
    }))
    parBloc[meilleur].push(it)
  }
  return parBloc
}

// Blocs ordonnés, fragments utiles seulement (sans les vides ni les ornements) : pour les tests.
export function decouperPage(items) {
  const { els } = separer(items)
  return els.length < FRAGMENTS_MIN ? [els.map((e) => e.it)] : decouper(els).map((b) => b.map((e) => e.it))
}

// Lignes au format d'`itemsToLines`, blocs mis bout à bout (chacun remis dans l'ordre du flux pdf.js).
export function lignesXY(items, styles = {}, { pageWidth = 595 } = {}) {
  const parBloc = blocsComplets(items)
  if (!parBloc) return itemsToLines(items, styles, { pageWidth })
  const rang = new Map((items || []).map((it, k) => [it, k]))
  return parBloc.flatMap((b) => itemsToLines(b.sort((p, q) => rang.get(p) - rang.get(q)), styles, { pageWidth }))
}

// Lecture d'une page : le moteur seul, sauf s'il lit en trois colonnes ou plus (`multiCol`), auquel cas le
// découpage en blocs, même si des lignes restent `multiCol` (la page reste alors en pause).
export function pageToLines(items, styles = {}, { pageWidth = 595 } = {}) {
  const lignes = itemsToLines(items, styles, { pageWidth })
  return lignes.some((l) => l.multiCol) ? lignesXY(items, styles, { pageWidth }) : lignes
}
