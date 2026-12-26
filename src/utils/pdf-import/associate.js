// Cœur PUR de l'association image → step (point #5). Aucune dépendance pdfjs/DOM.
// Relie une image extraite (avec position) à la ligne d'instruction qu'elle illustre :
//  1. ancrage géométrique : ligne de texte la plus proche de l'image (même page), le plus souvent
//     AU-DESSUS, ou une légende courte SOUS la photo quand elle est plus proche (anchorCandidates) ;
//  2. correspondance verbatim normalisée entre cette ligne et le texte d'un step ;
//  3. à défaut, l'étape qui précède l'image en ordre de lecture (passe 3, hors page 1) ;
//  4. succès → src poussée dans step.imgs (image consommée) ; échec → image renvoyée en galerie.
// Option { coverShown } : la page 1 est déjà rendue en couverture en tête de la visu, ses
// images n'entrent alors dans aucune passe (1 à 3), elles restent en galerie. Option
// { coverBox } : couverture rognée (cover-crop.js), seules les images de la page 1 dont le
// centre tombe dans le cadre en sont exclues. Décoration
// (image répétée, région vectorielle posée sur une photo) : exclue de toutes les passes
// (1 à 3), quelle que soit la couverture.
// Région vectorielle qui englobe des photos extraites : écartée (envelopesPhotos), même de la galerie.
// Après le rangement, une copie agrandie du même diagramme dans la même section est écartée
// (dup-images.js, règle 4).
// Un dessin rangé dans la partie d'un diagramme PAR TAILLE (titre avec ses tailles, ou titre de diagramme
// sur la même page que de tels titres : Salty Days, « Chart A size XS » avec ses consignes de rangs
// entre le titre et le dessin) en devient le diagramme, comme celui d'un titre collé à son dessin
// (promote-grids.js) : section `chart`, étape {chart} en tête, rangs à renseigner.
// Option { symbolZoneSections } ([{ page (1..n), id, titles }], cf. assemble.js) : l'image d'une
// zone de police de symboles (`symbolFont`) devient le diagramme de la section de zone de sa page,
// avant toute passe (Creamohne p5 à p7) ; les titres de cette section, lus sur sa page, la
// rendent active pour les images qui suivent.

import { findDuplicateKeys } from './dup-images'
import { isExplicitNoiseLine } from './boilerplate'
import { namesChart } from './chart-headings'
import { findFigureLabels, startX } from './figure-labels'

const ANCHOR_MAX_GAP = 140 // points PDF : au-delà, l'image n'illustre plausiblement plus la ligne
const MIN_MATCH_LEN = 8 // longueur mini d'une sous-chaîne pour valider un « contient »
const MIN_TOKENS = 4 // nb mini de mots communs pour l'appariement par recouvrement
const OVERLAP_RATIO = 0.7 // seuil de recouvrement de tokens

function norm(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // diacritiques
    .replace(/\{\{\d+\}\}/g, ' ') // marqueurs de taille
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

// Retire les tokens purement numériques : un step multi-tailles remplace ses
// nombres par un marqueur {{i}} (cf. norm), mais la ligne PDF brute au-dessus
// d'une image garde les chiffres littéraux (ex. « (40) 44 (48) br. » en fin de
// bloc replié). Comparer à chiffres retirés des deux côtés évite qu'un ancrage
// pourtant correct échoue seulement à cause de ce delta numérique.
function stripDigitTokens(s) {
  return s
    .split(' ')
    .filter((t) => t && !/^[0-9]+$/.test(t))
    .join(' ')
}

// Correspondance stricte (verbatim, chiffres inclus). Cherchée en premier, dans TOUTES
// les sections ; départage entre plusieurs steps par pickBest (cf. associateImages).
function lineMatchesStepExact(lineNorm, stepNorm, minContains = MIN_MATCH_LEN) {
  if (!lineNorm || !stepNorm) return false
  if (lineNorm.length >= minContains && stepNorm.includes(lineNorm)) return true
  if (stepNorm.length >= MIN_MATCH_LEN && lineNorm.includes(stepNorm)) return true
  const a = new Set(lineNorm.split(' ').filter(Boolean))
  const b = new Set(stepNorm.split(' ').filter(Boolean))
  const min = Math.min(a.size, b.size)
  if (min < MIN_TOKENS) return false
  let inter = 0
  for (const tkn of a) if (b.has(tkn)) inter += 1
  return inter / min >= OVERLAP_RATIO
}

// Correspondance de repli « chiffres neutralisés » (#1) : NE JAMAIS l'essayer sur
// tout le document (un final de rang générique — « terminer avec une mc » — revient
// dans quasi tous les rangs d'un patron crochet, donc une ligne repliée riche en
// chiffres matcherait par coïncidence n'importe quelle section antérieure). Réservé
// à l'appelant qui la restreint à la section active géométriquement (cf. section
// scoping dans associateImages).
function lineMatchesStepDigitFold(lineNorm, stepNorm) {
  if (!lineNorm || !stepNorm) return false
  const lineNoDigits = stripDigitTokens(lineNorm)
  const stepNoDigits = stripDigitTokens(stepNorm)
  if (lineNoDigits.length >= MIN_MATCH_LEN && stepNoDigits.includes(lineNoDigits)) return true
  if (stepNoDigits.length >= MIN_MATCH_LEN && lineNoDigits.includes(stepNoDigits)) return true
  return false
}

// Légende SOUS la photo (tutoriels Hobbii : Hurricane, Zig-Zag) : ligne courte, collée au bord bas de
// l'image et commençant dans son emprise horizontale (une légende de colonne, jamais le paragraphe
// pleine largeur qui suit). Elle l'emporte sur la ligne du dessus quand elle est plus proche.
const CAPTION_MAX_GAP = 40 // points PDF sous le bord bas
const CAPTION_MAX_LEN = 100 // caractères : au-delà, un paragraphe d'instruction, pas une légende
const MIN_CAPTION_CONTAINS = 5 // longueur mini (caractères normalisés) d'une légende numérotée pour valider un « contient »
// Légende numérotée (« 3. Work 1 dc… », « 4) … ») : seule forme retenue. Une ligne courte sous une
// photo peut aussi être le début du paragraphe suivant (Dorn, Cella, margrethe p3 : texte d'étape
// sous la photo de couverture), que la ligne du dessus décrit mieux.
const NUMBERED_CAPTION_RE = /^\s*\d+\s*[.)]\s*\S/
const CAPTION_X_TOL = 12 // points : une légende centrée ou en retrait commence un peu hors de l'image

// Une ligne recouvre-t-elle la photo horizontalement ? Chaque morceau de la ligne (`parts`, abscisse x)
// occupe [x, x + longueur du texte × 0,5 × taille] (estimation, comme cover-crop.js). Une ligne
// fusionnée sur deux colonnes (Hurricane : « 3. … » sous la photo de gauche, « 4. Ch 3. » sous celle de
// droite, un seul rang de texte) recouvre donc les deux photos ; une légende de colonne seule ne
// recouvre que la sienne. Aucune abscisse connue : pas de filtre.
function overlapsHorizontally(line, box) {
  const size = line.size || 10
  let known = false
  for (const p of line.parts || []) {
    if (p?.x == null) continue
    known = true
    const x1 = p.x + String(p.text ?? '').length * size * 0.5
    if (x1 >= box.x0 - CAPTION_X_TOL && p.x <= box.x1 + CAPTION_X_TOL) return true
  }
  return !known
}

// Ligne la plus proche AU-DESSUS du bord haut (même page, hors bruit d'édition : en-tête caché
// `hobbii-pattern-sku:`, pied, numéro de page), dans la limite ANCHOR_MAX_GAP.
function lineAboveOf(image, linesOfPage) {
  const top = image.y ?? 0
  let best = null
  let bestGap = Infinity
  for (const l of linesOfPage) {
    if (isExplicitNoiseLine(l.text)) continue
    const gap = (l.y ?? 0) - top // ligne au-dessus ⇒ gap positif
    if (gap >= 0 && gap < bestGap) {
      bestGap = gap
      best = l
    }
  }
  return best && bestGap <= ANCHOR_MAX_GAP ? { line: best, gap: bestGap } : null
}

// Légende numérotée la plus proche SOUS une photo (jamais sous une région vectorielle : un cadre, un
// bandeau ou un schéma n'a pas de légende de photo). À distance égale (deux légendes de colonnes sur le
// même rang), celle qui COMMENCE dans l'emprise de la photo.
function captionBelowOf(image, linesOfPage) {
  if (image.kind === 'reference') return null
  const b = boxOf(image)
  let best = null
  let bestGap = Infinity
  let bestStarts = false
  for (const l of linesOfPage) {
    const text = String(l.text ?? '')
    if (isExplicitNoiseLine(text) || text.trim().length > CAPTION_MAX_LEN || !NUMBERED_CAPTION_RE.test(text)) continue
    const under = b.y0 - (l.y ?? 0) // ligne sous le bord bas ⇒ positif
    if (under <= 0 || under > CAPTION_MAX_GAP || !overlapsHorizontally(l, b)) continue
    const x0 = l.parts?.[0]?.x
    const starts = x0 == null || (x0 >= b.x0 - CAPTION_X_TOL && x0 <= b.x1)
    if (under < bestGap - 0.5 || (Math.abs(under - bestGap) <= 0.5 && starts && !bestStarts)) {
      best = l
      bestGap = under
      bestStarts = starts
    }
  }
  return best ? { line: best, gap: bestGap } : null
}

// Page « légendes sous les photos » : au moins deux photos y ont une légende numérotée collée dessous
// (tutoriels Hobbii). Sur une telle page, la ligne du dessus d'une photo est le plus souvent le bout de
// la légende de la rangée précédente (« …shown by the needle. »), jamais ce qu'elle illustre.
const CAPTION_PAGE_MIN = 2
function captionLayoutPages(imgs, pages) {
  const count = new Map()
  for (const im of imgs) {
    const pageIdx = (im.page || 1) - 1
    if (captionBelowOf(im, pages[pageIdx] || [])) count.set(pageIdx, (count.get(pageIdx) || 0) + 1)
  }
  return new Set([...count].filter(([, n]) => n >= CAPTION_PAGE_MIN).map(([p]) => p))
}

// Lignes d'ancrage possibles d'une image, par ordre d'essai. La ligne la plus proche AU-DESSUS reste la
// première, sauf : s'il n'y en a pas, si une légende numérotée sous la photo est plus proche, ou si la
// page est en mode « légendes sous les photos » (captionLayout) ; la légende passe alors devant. Elle
// reste en dernier recours quand la ligne du dessus (intertitre « Row 1: », texte hors patron) ne
// rattache aucune étape.
function anchorCandidates(image, linesOfPage, captionLayout = false) {
  const above = lineAboveOf(image, linesOfPage)
  const below = captionBelowOf(image, linesOfPage)
  const out = []
  if (below && (captionLayout || !above || below.gap < above.gap)) out.push({ line: below.line, caption: true })
  if (above) out.push({ line: above.line, caption: false })
  if (below && !out.some((c) => c.line === below.line)) out.push({ line: below.line, caption: true })
  return out
}

// Continuité générique entre une suite de clés déjà normalisées (une ligne PDF par index)
// et un step : -1 si la clé d'ancrage elle-même n'est pas contenue dans le step
// (correspondance par recouvrement de mots seulement en passe 1, ou coïncidence isolée en
// passe 3), sinon le nombre de clés PRÉCÉDENTES qu'on peut lui accoler en gardant le tout
// contenu dans le step. Distingue deux rangs qui finissent pareil (« terminer avec une mc ») :
// seul le vrai prolonge les lignes au-dessus. Bornée à CONTINUITY_MAX_LINES lignes.
const CONTINUITY_MAX_LINES = 8

function continuityFromKeys(keys, anchorIdx, stepText) {
  if (anchorIdx < 0 || !stepText) return -1
  let tail = keys[anchorIdx]
  if (!tail || !stepText.includes(tail)) return -1
  let n = 0
  for (let i = anchorIdx - 1; i >= 0 && n < CONTINUITY_MAX_LINES; i--) {
    const prev = keys[i]
    const joined = prev ? `${prev} ${tail}` : tail
    if (!stepText.includes(joined)) break
    tail = joined
    n += 1
  }
  return n
}

// Continuité entre le texte au-dessus de l'image et un step, dans la normalisation de la
// passe (`fold` : chiffres neutralisés des deux côtés, sinon texte normalisé tel quel),
// pour les lignes de LA MÊME PAGE (passes 1 et 2). Cf. `continuityFromKeys` pour la passe 3,
// qui parcourt tout le document.
function continuity(stepText, anchorIdx, linesOfPage, fold) {
  const keys = linesOfPage.map((l) => (fold ? stripDigitTokens(norm(l.text)) : norm(l.text)))
  return continuityFromKeys(keys, anchorIdx, stepText)
}

// `sectionStarts` ([{ page (0..n), y, id }], donné par l'assemblage) : vraie place de chaque titre. Le même
// texte lu dans une AUTRE section n'est qu'une légende (« Left side » sous chaque diagramme, titre d'une
// partie de l'encolure) : il n'attire pas l'image vers la section de ce titre. Avant toute section
// (sommaire), rien ne permet de juger : il reste un titre.
function captionTest(outSections, sectionStarts) {
  const starts = sectionStarts
    .map(({ page, y, id }) => ({ page, y, secIdx: outSections.findIndex((s) => s.id === id) }))
    .filter((s) => s.secIdx >= 0)
    .sort((a, b) => a.page - b.page || b.y - a.y)
  return (ev) => {
    const own = starts.find((s) => s.secIdx === ev.secIdx)
    if (!own || (own.page === ev.page && own.y === ev.y)) return false
    const current = activeSectionIndex(starts, ev.page, ev.y)
    return current != null && current !== ev.secIdx
  }
}

// Repère, pour chaque section dont le titre apparaît verbatim comme ligne PDF
// (la plupart des sections « ## Titre » — pas l'intro synthétique « Présentation »),
// sa position de lecture (page, y) → sert à déterminer la section géométriquement
// ACTIVE à l'endroit d'une image (cf. activeSectionIndex), pour scoper le repli
// « chiffres neutralisés ». Renvoyé trié en ordre de lecture (page croissant,
// y décroissant = haut → bas de page).
export function buildTitleEvents(outSections, pages, symbolZoneSections = [], sectionStarts = []) {
  const events = []
  const isCaption = captionTest(outSections, sectionStarts)
  outSections.forEach((sec, secIdx) => {
    const titleNorm = norm(sec.title)
    if (!titleNorm) return
    pages.forEach((lines, pageIdx) => {
      ;(lines || []).forEach((l) => {
        const ev = { page: pageIdx, y: l.y ?? 0, secIdx }
        if (norm(l.text) === titleNorm && !isCaption(ev)) events.push(ev)
      })
    })
  })
  // Section de zone de police de symboles (Creamohne p5 à p7) : son titre réunit plusieurs titres
  // de diagramme (« Chart-E · Chart-D »), qu'aucune ligne ne porte telle quelle. Chacun de ces
  // titres, lu sur la page de la zone, la situe.
  for (const { secIdx, page, titles } of zoneTitleSets(outSections, symbolZoneSections)) {
    for (const l of pages[page - 1] || []) {
      if (titles.has(norm(l.text))) events.push({ page: page - 1, y: l.y ?? 0, secIdx })
    }
  }
  events.sort((a, b) => a.page - b.page || b.y - a.y)
  return events
}

// Sections de zone présentes : { secIdx, page (1..n), titles: Set des titres normalisés }.
function zoneTitleSets(outSections, symbolZoneSections) {
  const out = []
  for (const z of Array.isArray(symbolZoneSections) ? symbolZoneSections : []) {
    const secIdx = z?.id ? outSections.findIndex((s) => s.id === z.id) : -1
    if (secIdx < 0 || !Number.isInteger(z.page)) continue
    out.push({ secIdx, page: z.page, titles: new Set((z.titles || []).map(norm).filter(Boolean)) })
  }
  return out
}

// Vrai si l'image d'une zone de police de symboles est rangée par la pré-passe de associateImages
// dans la section de zone de sa page. Partagé avec l'orchestrateur (index.js), qui n'assemble
// que les zones dont l'image sera rangée. Écartées : la page 1 (la couverture la montre déjà,
// aucune section de zone n'y est créée, cf. assemble.js) et la décoration répétée. PAS
// `regionOverPhoto` : la boîte d'une zone couvre souvent toute la page, une photo dessous ne fait
// pas du diagramme en police de symboles un rendu de cette photo.
export function placesZoneImage(image) {
  return !!image?.symbolFont && !image.repeated && (image.page || 1) > 1
}

// Index de la section active en (imagePageIdx, imageY) : le dernier titre en
// ordre de lecture situé À ou AVANT cette position (page antérieure, ou même
// page avec y >= imageY càd au-dessus/à hauteur). null si indéterminable
// (aucun titre localisé avant l'image — ex. image dans l'intro).
export function activeSectionIndex(titleEvents, imagePageIdx, imageY) {
  let active = null
  for (const ev of titleEvents) {
    const before = ev.page < imagePageIdx || (ev.page === imagePageIdx && ev.y >= imageY)
    if (!before) break // trié en ordre de lecture : rien après ne peut plus être "avant"
    active = ev.secIdx
  }
  return active
}

// Passe 3 (spec 2026-09-26-visu-patron-couverture-photos) : une image que le texte juste
// au-dessus ne rattache pas va sous l'étape qui la PRÉCÈDE en ordre de lecture, comme on la
// voit dans le PDF. On remonte ligne à ligne depuis sa position, en franchissant les sauts
// de page, sur au plus PLACE_MAX_LINES lignes : au-delà (glossaire, abréviations), une
// étape retrouvée serait trop lointaine pour être la bonne, l'image reste en galerie.
const PLACE_MAX_LINES = 80

// Toutes les lignes du document en ordre de lecture. `norm` : texte normalisé tel quel
// (sert à distinguer deux titres qui ne diffèrent que par un chiffre, ex. « MOTIF 1 » /
// « MOTIF 2 ») ; `key` : la même, chiffres neutralisés (les étapes multi-tailles
// remplacent leurs nombres par des marqueurs {{i}}), utilisée en repli.
function flattenLines(pages) {
  const flat = []
  pages.forEach((lines, pageIdx) => {
    for (const l of lines || []) {
      if (isExplicitNoiseLine(l.text)) continue // jamais une ancre (en-tête caché, pied de page)
      const n = norm(l.text)
      flat.push({ page: pageIdx, y: l.y ?? 0, norm: n, key: stripDigitTokens(n) })
    }
  })
  return flat
}

// Index, dans `flat`, de la première ligne qui suit l'image en ordre de lecture : la
// première ligne de sa page sous son bord haut (tolérance 1 pt), sinon la première ligne
// des pages suivantes, sinon la fin du document.
function readingPosition(image, flat) {
  const pageIdx = (image.page || 1) - 1
  const top = image.y ?? 0
  const below = flat.findIndex((l) => l.page === pageIdx && l.y < top - 1)
  if (below >= 0) return below
  const next = flat.findIndex((l) => l.page > pageIdx)
  return next >= 0 ? next : flat.length
}

// Boîte d'une image en points PDF, y vers le HAUT : `x`,`y` (bord haut) sont en points,
// `w`,`h` en px CSS (taille affichée) → ×72/96.
const CSS2PT = 72 / 96
function boxOf(im) {
  const x0 = im.x ?? 0
  const top = im.y ?? 0
  return { x0, x1: x0 + (im.w || 0) * CSS2PT, y0: top - (im.h || 0) * CSS2PT, y1: top }
}
function intersectionArea(a, b) {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)
  return w > 0 && h > 0 ? w * h : 0
}
// Une région vectorielle (cadre, légendes) posée sur une photo de la même page en est un
// rendu : la placer dans le fil redoublerait la photo, en petit. Seuil : le quart de la photo.
const REGION_OVER_PHOTO_RATIO = 0.25
function regionOverPhoto(image, imgs) {
  if (image.kind !== 'reference') return false
  const box = boxOf(image)
  return imgs.some((o) => {
    if (o === image || o.kind === 'reference' || o.kind === 'grid' || o.page !== image.page) return false
    const ob = boxOf(o)
    const area = (ob.x1 - ob.x0) * (ob.y1 - ob.y0)
    return area > 0 && intersectionArea(box, ob) >= REGION_OVER_PHOTO_RATIO * area
  })
}

// Région vectorielle (`reference`) qui ENGLOBE des photos déjà extraites : cadre de page, bandeau, cadre
// de photos (Dragon p1-p2, Hurricane, Zig-Zag, Arctic p4). C'est un second rendu de ces photos (souvent
// avec le texte et les marges de la page), pas un schéma : écartée, ni dans le fil ni en galerie. Trois
// signes, mesurés sur 17 PDF : plusieurs photos y tiennent presque entièrement (ENVELOP_CONTAIN) ; les
// photos couvrent l'essentiel de la région (ENVELOP_MASS : rendu rogné d'une photo) ; la région couvre
// presque toute la page (ENVELOP_PAGE, `pageW`/`pageH` posés par l'extraction) ET contient une photo.
// Une SEULE photo dans une région plus petite que la page n'est PAS un signe suffisant : Anders p5 en a
// une (la grille) dans une figure annotée (flèches, légende) qui est le vrai schéma ; Bonnet p1-p2 (photo
// + texte de la page) reste donc en galerie, limite assumée. Jamais une zone de police de symboles (sa
// boîte couvre souvent la page, cf. placesZoneImage) ni une grille ; les images répétées (logo) ne
// comptent pas comme photos.
const ENVELOP_CONTAIN = 0.85
const ENVELOP_MASS = 0.6
const ENVELOP_PAGE = 0.8
export function envelopesPhotos(image, imgs) {
  if (image?.kind !== 'reference' || image.symbolFont) return false
  const box = boxOf(image)
  const area = (box.x1 - box.x0) * (box.y1 - box.y0)
  if (!(area > 0)) return false
  let mass = 0
  let contained = 0
  for (const o of imgs) {
    if (o === image || o.kind === 'reference' || o.kind === 'grid' || o.repeated || o.page !== image.page) continue
    const ob = boxOf(o)
    const oArea = (ob.x1 - ob.x0) * (ob.y1 - ob.y0)
    if (!(oArea > 0)) continue
    const inter = intersectionArea(box, ob)
    if (inter / oArea >= ENVELOP_CONTAIN) contained += 1
    mass += inter
  }
  if (contained >= 2 || mass / area >= ENVELOP_MASS) return true
  const pageArea = (image.pageW || 0) * (image.pageH || 0) // px CSS, comme w et h
  return contained >= 1 && pageArea > 0 && ((image.w || 0) * (image.h || 0)) / pageArea >= ENVELOP_PAGE
}

// Schéma annoté : des étiquettes de schéma (figure-labels.js : « RIGHT FRONT », « CO EDGE », numéros de
// parties) sont écrites en texte DANS la boîte de l'image. Un tel dessin montre le patron entier (carte des
// parties), il n'illustre pas l'étape qui précède par hasard : la passe par position (passe 3) et le
// prolongement de série ne le rangent pas, il reste en galerie, visible de tous. Une ligne qui le
// présente (« See the figure below: ») le rattache toujours, par les passes 1 et 2.
function carriesFigureLabels(image, linesOfPage) {
  const labels = findFigureLabels(linesOfPage)
  if (!labels.size) return false
  const b = boxOf(image)
  for (const l of labels) {
    const x = startX(l)
    const y = l.y
    if (x != null && Number.isFinite(y) && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return true
  }
  return false
}

// Centre de l'image dans le cadre de la couverture rognée.
function inBox(image, box) {
  if (!box) return false
  const b = boxOf(image)
  const cx = (b.x0 + b.x1) / 2
  const cy = (b.y0 + b.y1) / 2
  return cx >= box.x0 && cx <= box.x1 && cy >= box.y0 && cy <= box.y1
}

// Dessin raster d'un diagramme : au moins ce côté en px CSS (comme chart-headings.js, en deçà c'est un
// symbole ou un petit tableau).
const CHART_MIN_SIDE = 100

// Après le rangement : le dessin que les passes ont rangé en image d'une étape de la partie d'un diagramme
// par taille devient le diagramme de cette partie. Étroit à dessein : le document doit avoir des titres de
// diagramme par taille (`chartSections`) ; la partie est l'une d'elles, OU une partie de diagramme sans
// tailles titrée sur la même page que l'une d'elles (« Chart C » sous « Chart B size 2XL ») ; le dessin est
// une image raster d'au moins CHART_MIN_SIDE px, sur la page du titre, et le seul de la partie. Au moindre
// doute (deux dessins, une région dessinée, un autre titre), l'image reste où les passes l'ont mise.
function promoteSectionCharts(outSections, attached, imgs, { chartSections, sectionStarts }) {
  const scopedIds = new Set(chartSections.map((c) => c.id))
  const scopedPages = new Set(chartSections.map((c) => c.page)) // 1..n
  const startOf = new Map(sectionStarts.map((s) => [s.id, s]))
  const bySection = new Map()
  for (const e of attached) {
    if (!e.st.imgs?.includes(imgs[e.key].src)) continue // retirée par la règle 4
    if (!bySection.has(e.section)) bySection.set(e.section, [])
    bySection.get(e.section).push(e)
  }
  for (const [sec, list] of bySection) {
    if (sec.chart || sec.kind !== 'diagramme' || list.length !== 1) continue
    const start = startOf.get(sec.id)
    const own = scopedIds.has(sec.id) || (!!start && scopedPages.has(start.page + 1) && namesChart(sec.title))
    if (!own) continue
    const [{ key, st }] = list
    const image = imgs[key]
    const onTitlePage = start ? image.page - 1 === start.page && image.y < start.y : scopedPages.has(image.page)
    if (image.kind || image.repeated || !onTitlePage || !(image.w >= CHART_MIN_SIDE && image.h >= CHART_MIN_SIDE)) continue
    st.imgs = st.imgs.filter((src) => src !== image.src)
    if (!st.imgs.length) delete st.imgs
    sec.chart = { rows: 0, cols: 0, img: image.src, repeat: '', readDir: '', builtinLegend: false, ...(sec.sizes ? { sizes: sec.sizes } : {}) }
    sec.steps.unshift({ chart: true })
  }
}

export function associateImages(sections, imagesWithPos, linesByPage, { coverShown = false, coverBox = null, symbolZoneSections = [], chartSections = [], chapterStarts = [], chapterEnds = [], sectionStarts = [] } = {}) {
  const imgs = Array.isArray(imagesWithPos) ? imagesWithPos : []
  const pages = Array.isArray(linesByPage) ? linesByPage : []
  const secList = Array.isArray(sections) ? sections : []
  // Copie : nouveaux objets step (imgs additif), on ne mute jamais l'entrée.
  const outSections = secList.map((sec) => ({
    ...sec,
    steps: (sec.steps || []).map((st) => ({ ...st })),
  }))
  const consumed = new Set()
  const attached = [] // { key, section, hash, w, h, st } pour le dédoublonnage (règle 4)
  const zoneSets = zoneTitleSets(outSections, symbolZoneSections)
  // Débuts de partie connus de l'assemblage (`chapterEnds`, patrons à chapitres seulement).
  const titleEvents = [
    ...buildTitleEvents(outSections, pages, symbolZoneSections, sectionStarts),
    ...chapterEnds.map(({ page, y, id }) => ({ page, y, secIdx: outSections.findIndex((s) => s.id === id) }))
      .filter((e) => e.secIdx >= 0),
  ].sort((a, b) => a.page - b.page || b.y - a.y)
  // Sous-titres de chapitre (chapters.js : techniques, conseils, fournitures) : leur texte est dans
  // l'aide-mémoire, où le format n'admet pas d'image. Une image placée après l'un d'eux et avant le
  // titre suivant va en galerie ; sans cela la passe 3 remonterait jusqu'à une étape sans rapport.
  const CHAPTER = -1
  const chapterEvents = [...titleEvents, ...chapterStarts.map((c) => ({ ...c, secIdx: CHAPTER }))]
    .sort((a, b) => a.page - b.page || b.y - a.y)
  const inChapter = (image) =>
    chapterStarts.length > 0 && activeSectionIndex(chapterEvents, (image.page || 1) - 1, image.y ?? 0) === CHAPTER

  // Diagramme réservé à des tailles (`chartSections` : [{ page (1..n), id }]) qui a déjà son image :
  // il ne reçoit que des images de sa page. Une image d'une page suivante sans texte reconnu
  // (tableau de mesures) y serait masquée aux autres tailles ; elle va en galerie, visible de tous.
  const chartPages = new Map(chartSections.map((c) => [c.id, c.page]))
  const reserved = (sec, image) => !!sec.chart && chartPages.has(sec.id) && chartPages.get(sec.id) !== (image.page || 1)

  function attach(sec, st, image, idx) {
    if (!Array.isArray(st.imgs)) st.imgs = []
    st.imgs.push(image.src)
    consumed.add(idx)
    attached.push({ key: idx, section: sec, hash: image.hash, w: image.w, h: image.h, st })
  }

  // Couverture affichée (rendu de la page 1 en tête de la visu) : la page 1 s'y voit déjà en
  // entier, ses images n'entrent pas dans le fil, par aucune passe. La décoration (image
  // répétée : logo, en-tête ; région posée sur une photo : cadre et légendes d'une photo
  // extraite à part) n'illustre pas le patron : galerie aussi.
  const excluded = (image) => {
    const pageIdx = (image.page || 1) - 1
    return (pageIdx === 0 && (coverShown || inBox(image, coverBox))) || image.repeated || regionOverPhoto(image, imgs)
  }
  // Régions qui englobent des photos : écartées, même de la galerie.
  const enveloping = new Set(imgs.map((im, idx) => (envelopesPhotos(im, imgs) ? idx : -1)).filter((idx) => idx >= 0))

  // Image d'une zone de police de symboles (Creamohne p5 à p7) : diagramme de la section de zone
  // de sa page, sous la forme d'une image nue en section {chart} (étape diagramme en tête, comme
  // promote-grids.js et le parseur Rowtine-MD). Faite AVANT les passes : l'étape ajoutée en tête
  // décale les index d'étapes, calculés juste après.
  imgs.forEach((image, idx) => {
    if (!placesZoneImage(image)) return
    const zone = zoneSets.find((z) => z.page === (image.page || 1))
    const sec = zone && outSections[zone.secIdx]
    if (!sec || sec.chart) return
    sec.chart = { rows: 0, cols: 0, img: image.src, repeat: '', readDir: '', builtinLegend: false, ...(sec.sizes ? { sizes: sec.sizes } : {}) }
    sec.steps.unshift({ chart: true })
    consumed.add(idx)
  })

  // Normalisations des steps calculées une fois (texte brut et chiffres neutralisés).
  const stepNorms = outSections.map((sec) =>
    sec.steps.map((st) => {
      if (!st.t) return null
      const n = norm(st.t)
      return { n, folded: stripDigitTokens(n) }
    }),
  )

  // Parmi plusieurs steps qui correspondent, le meilleur : celui que le texte au-dessus
  // de l'image (passes 1-2) ou les lignes qui la précèdent en ordre de lecture (passe 3)
  // prolongent le plus loin (continuité, cf. `continuityOf`, fourni par l'appelant : deux
  // rangs « 9. Crochet 1 dc cluster » et « 26. Crochet 1 dc cluster », ou deux rangs qui
  // finissent par la même formule, ne se valent pas), puis celui de la section active,
  // puis le premier en ordre du document (comportement historique à égalité).
  function pickBest(candidates, continuityOf, activeIdx) {
    let best = null
    let bestKey = null
    for (const c of candidates) {
      const key = [continuityOf(c), c.si === activeIdx ? 1 : 0]
      if (!best || key[0] > bestKey[0] || (key[0] === bestKey[0] && key[1] > bestKey[1])) {
        best = c
        bestKey = key
      }
    }
    return best
  }

  const flat = flattenLines(pages)
  const isCaption = captionTest(outSections, sectionStarts)
  const flatKeys = flat.map((l) => l.key)
  // Titre verbatim (distingue « MOTIF 1 » de « MOTIF 2 », que le repli chiffres neutralisés
  // ferait toutes deux tomber sur « motif ») et titre replié (repli, cf. plus bas).
  const titleNorms = outSections.map((sec) => norm(sec.title))
  const titleKeys = outSections.map((sec) => stripDigitTokens(norm(sec.title)))
  // Première étape TEXTE d'une section (-1 si aucune) : une étape diagramme ne porte pas
  // d'image en Rowtine-MD (une image nue dans une section y est lue comme un diagramme).
  const firstTextStep = (si) => outSections[si].steps.findIndex((st) => st.t && !st.chart)

  // Passe 3 : cible { si, k } de l'étape qui précède l'image en ordre de lecture, ou null.
  function placeByPosition(image, activeIdx) {
    const pageIdx = (image.page || 1) - 1
    // Page hors du document (donnée d'entrée aberrante) : rien à remonter, galerie.
    if (pageIdx >= pages.length) return null
    const pos = readingPosition(image, flat)
    for (let j = pos - 1; j >= 0 && j >= pos - PLACE_MAX_LINES; j--) {
      const lineKey = flat[j].key
      if (!lineKey) continue
      const lineNorm = flat[j].norm
      // Titre de section : verbatim d'abord (jamais de confusion entre deux titres qui ne
      // diffèrent que par un chiffre) ; à défaut, repli chiffres neutralisés en préférant
      // la section active si plusieurs titres repliés coïncident, sinon la première.
      let ti = lineNorm ? titleNorms.indexOf(lineNorm) : -1
      // Titre de diagramme d'une section de zone, lu sur la page de cette zone.
      if (ti < 0 && lineNorm) ti = zoneSets.find((z) => z.page === flat[j].page + 1 && z.titles.has(lineNorm))?.secIdx ?? -1
      if (ti < 0) {
        const foldedMatches = []
        titleKeys.forEach((tk, si) => {
          if (tk && tk === lineKey) foldedMatches.push(si)
        })
        if (foldedMatches.length) ti = foldedMatches.includes(activeIdx) ? activeIdx : foldedMatches[0]
      }
      if (ti >= 0 && isCaption({ page: flat[j].page, y: flat[j].y, secIdx: ti })) ti = -1
      if (ti >= 0) {
        const k = firstTextStep(ti)
        if (k >= 0) return { si: ti, k }
        continue
      }
      if (lineKey.length < MIN_MATCH_LEN) continue
      const cands = []
      stepNorms.forEach((row, si) =>
        row.forEach((sn, k) => {
          if (sn && !outSections[si].steps[k].chart && sn.folded.includes(lineKey)) cands.push({ si, k })
        }),
      )
      if (cands.length) return pickBest(cands, (c) => continuityFromKeys(flatKeys, j, stepNorms[c.si][c.k].folded), activeIdx)
    }
    return null
  }

  // Passes 1 et 2 : cible { si, k } par la ligne d'ancrage (cf. anchorCandidates), ou null.
  function placeByAnchor(image, linesOfPage, secIdx, captionLayout) {
    for (const { line, caption } of anchorCandidates(image, linesOfPage, captionLayout)) {
      const target = placeByAnchorLine(line, linesOfPage, secIdx, caption)
      if (target) return target
    }
    return null
  }

  function placeByAnchorLine(anchor, linesOfPage, secIdx, caption = false) {
    const lineNorm = norm(anchor.text)
    // Légende numérotée sous la photo (« 4. Ch 3. » : 6 caractères) : trop courte pour la sous-chaîne
    // ordinaire, mais son numéro la rend assez précise pour être cherchée dans le texte d'une étape.
    const minContains = caption && /^\d+ /.test(lineNorm) ? MIN_CAPTION_CONTAINS : MIN_MATCH_LEN
    if (!lineNorm) return null
    const anchorIdx = linesOfPage.indexOf(anchor)

    // Passe 1 : correspondance stricte, cherchée dans TOUTES les sections. Si plusieurs
    // steps correspondent, pickBest départage (avant : le 1er en ordre du document,
    // qui reste le choix à égalité).
    const exact = []
    outSections.forEach((sec, si) => {
      sec.steps.forEach((st, k) => {
        const sn = stepNorms[si][k]
        if (sn && lineMatchesStepExact(lineNorm, sn.n, minContains)) exact.push({ si, k })
      })
    })
    if (exact.length) return pickBest(exact, (c) => continuity(stepNorms[c.si][c.k].n, anchorIdx, linesOfPage, false), secIdx)

    // Passe 2 (#1, repli) : correspondance chiffres neutralisés, restreinte à la
    // SEULE section géométriquement active à la position de l'image, jamais tout
    // le document (cf. lineMatchesStepDigitFold). Si la section active est
    // indéterminable, on n'essaie pas ce repli.
    if (secIdx == null || !outSections[secIdx]) return null
    const folded = []
    outSections[secIdx].steps.forEach((st, k) => {
      const sn = stepNorms[secIdx][k]
      if (sn && lineMatchesStepDigitFold(lineNorm, sn.n)) folded.push({ si: secIdx, k })
    })
    return folded.length
      ? pickBest(folded, (c) => continuity(stepNorms[c.si][c.k].folded, anchorIdx, linesOfPage, true), secIdx)
      : null
  }

  // Région dessinée qui contient, en haut, le titre d'une partie (Petit gilet, « TORSADE » dans
  // le cadre de son diagramme) : ce titre n'est jamais « au-dessus » d'elle, les passes la
  // rattacheraient à la page précédente. Un seul titre, sinon on laisse faire les passes.
  function placeByInnerTitle(image, linesOfPage) {
    // Une seule colonne : un cadre plus large que la demi-page (encadré, tableau) n'est pas jugé.
    if (image.kind !== 'reference' || !(image.w <= image.pageW / 2)) return null
    const right = image.x + image.w * 0.75 // px CSS → points
    const hits = new Set()
    for (const l of linesOfPage) {
      const x = l.x ?? l.parts?.[0]?.x
      const inside = x >= image.x - 2 && x <= right && l.y <= image.y && l.y >= image.y - 2 * (l.size || 10)
      const si = inside ? titleNorms.indexOf(norm(l.text)) : -1
      if (si >= 0 && firstTextStep(si) >= 0) hits.add(si)
    }
    if (hits.size !== 1) return null
    const [si] = hits
    return { si, k: firstTextStep(si) }
  }

  const captionPages = captionLayoutPages(imgs.filter((im, idx) => !consumed.has(idx) && !excluded(im)), pages)

  // Dernière image rattachée (toutes passes) : une image sans texte reconnu sur la même
  // page ou la suivante prolonge la même série (diagramme découpé sur plusieurs pages).
  let last = null
  imgs.forEach((image, idx) => {
    const pageIdx = (image.page || 1) - 1
    // Déjà rangée (image de zone, ci-dessus), couverture ou décoration (cf. `excluded`).
    if (consumed.has(idx) || excluded(image) || inChapter(image)) return
    const linesOfPage = pages[pageIdx] || []
    const secIdx = activeSectionIndex(titleEvents, pageIdx, image.y ?? 0)
    let target =
      placeByInnerTitle(image, linesOfPage) || placeByAnchor(image, linesOfPage, secIdx, captionPages.has(pageIdx))
    // Page 1 exclue de la passe 3 en toutes circonstances : sans couverture rendue, une
    // image de la page 1 n'a pas d'étape « précédente » qui ait un sens. La sortie
    // anticipée plus haut gère couverture et décoration pour toutes les passes (1 à 3).
    if (!target && pageIdx > 0) {
      if (carriesFigureLabels(image, linesOfPage)) return
      target = placeByPosition(image, secIdx)
      // Prolongement borné à une page en AVANT seulement : l'appelant trie `imagesWithPos` en
      // ordre de lecture (cf. pdf-import/index.js), donc une image plus tôt dans le document ne
      // doit jamais hériter du step d'une image déjà vue plus loin.
      if (!target && last && pageIdx - last.pageIdx >= 0 && pageIdx - last.pageIdx <= 1) target = last.target
    }
    if (!target || reserved(outSections[target.si], image)) return
    attach(outSections[target.si], outSections[target.si].steps[target.k], image, idx)
    last = { pageIdx, target }
  })

  // Règle 4 : copie agrandie d'un diagramme rangée deux fois dans la même section. Écartée
  // (ni étape ni galerie : c'est le même dessin), seulement avec deux empreintes.
  const dups = findDuplicateKeys(attached)
  for (const e of attached) {
    if (!dups.has(e.key)) continue
    const k = e.st.imgs.indexOf(imgs[e.key].src)
    if (k >= 0) e.st.imgs.splice(k, 1)
    if (!e.st.imgs.length) delete e.st.imgs
  }

  promoteSectionCharts(outSections, attached, imgs, { chartSections, sectionStarts })

  const gallery = imgs
    .filter((_, idx) => !consumed.has(idx) && !enveloping.has(idx))
    .map(({ src, page, w, h }) => ({ src, page: page || 0, w: w || 0, h: h || 0 }))

  return { sections: outSections, gallery }
}
