// Étiquettes de portée par taille rattachées à la partie qui les précède (tâche 6, Salty Days, 25/12/2026).
//
// « Only sizes S and L: », « All sizes: », « All other sizes: », « Continue as follows (all sizes): » et
// « SECTION 3: » sont promues titres par la segmentation (blanc au-dessus, ou grande police), mais ce ne sont
// pas de nouveaux éléments du vêtement : c'est la suite de la MÊME partie (« BACK YOKE », « SLEEVES »…) pour
// certaines tailles. Le patron de 9 tailles éclatait ainsi en 65 sections au lieu de 21 parties.
//
// Décision de Julien (25/12) : le format `.rowtine` et son lecteur ne changent pas. La portée reste dans la partie
// parente comme ligne `> {tailles …}` (une note ordinaire au milieu de la partie, car seule la première ligne
// d'une partie est lue comme portée). Contrepartie assumée : pas de grisage par taille à l'intérieur d'une partie.
//
// Rien n'est perdu : le texte de chaque étiquette devient une note, et ses rangs rejoignent la partie. Une portée
// qu'on ne sait pas lire, ou « All other sizes » sans étiquette avant elle, garde son titre en remarque grasse
// et donne un avertissement, jamais un silence. Sans partie qui précède, la section reste telle quelle.
import { resolveScopeLabel, resolveSizeScope, spillIndex } from './size-scope'
import { PIECE_KINDS } from './chapters'
import { mdSizeLabel } from '../pattern-md/meta'

const bare = (title) => String(title ?? '').trim().replace(/\s*[:.]+$/, '')

// Une étiquette de portée écrite comme une ligne du texte (même corps, pas de gras) est une instruction au milieu
// de la partie. Écrite en gras ou en plus grand, c'est un vrai titre de bloc : il garde sa section, donc son
// grisage par taille (spec 2026-12-18) ; le banc de corpus a des patrons entiers faits de ces blocs.
const INLINE_RATIO = 1.1
const isInline = (sec, bodySize) => {
  const line = sec.titleLine
  if (!line || line.bold) return false
  return !Number.isFinite(bodySize) || !Number.isFinite(line.size) || line.size <= bodySize * INLINE_RATIO
}

// Un bloc commun avalé par la dernière étiquette (rien ne la ferme) : il commence au premier nombre donné à une
// autre taille et repasse en tête de la section suivante, comme pour les sections par taille (assemble.js).
const perSize = (v, n) => v.length === n && v.every((x) => /\d/.test(x)) && new Set(v).size > 1

// Une section peut-elle être une étiquette ? Jamais un diagramme, une rubrique, du bruit, une zone de symboles.
const canBeLabel = (sec) =>
  !sec.ref && !sec.noise && !sec.intro && !sec.symbolZone && !sec.chapterEntry && !sec.titleLine?.openSizes &&
  sec.kind !== 'diagramme'

// Phrase d'annonce promue titre (« Work 2 setup rows as follows: », « After completing Chart B, work as
// follows: ») : elle annonce les rangs qui suivent et ne nomme aucune partie. Même formule de fin de titre que
// segment.js (kindForTitle). Sans elle, la suite d'étiquettes se coupe à chaque annonce et la partie éclate encore.
const LEAD_IN_RE = /\b(?:as\s+follows|comme\s+suit|wie\s+folgt|como\s+sigue|als\s+volgt)\s*:?\s*$/iu

// Type de l'étiquette : { type } de resolveScopeLabel, ou 'leadin' pour une phrase d'annonce, ou 'none'.
function classify(sec, sizeLabels, bodySize) {
  if (!canBeLabel(sec) || !Array.isArray(sizeLabels) || sizeLabels.length < 2) return { type: 'none' }
  let label = resolveScopeLabel(sec.title, sizeLabels)
  if (label.type === 'none' && LEAD_IN_RE.test(bare(sec.title))) label = { type: 'leadin' }
  if (label.type !== 'section' && !isInline(sec, bodySize)) return { type: 'none' }
  return label
}

// `stepsOf(sec)` : les étapes de la section (presteps ou lignes lues). `rescued` : remarques ajoutées ici,
// exclues du compte de confiance. Rend { sections, warnings: [{ section, sizes }] }.
export function attachScopeSections(work, { sizeLabels, stepsOf, rescued, bodySize }) {
  const out = []
  const warnings = []
  let seen = new Set() // tailles déjà citées par les étiquettes « seulement » de la suite en cours
  const note = (t) => {
    const st = { t, note: true }
    rescued?.add(st)
    return st
  }
  const scopeNote = (sizes) => note(`{tailles ${sizes.map(mdSizeLabel).join(', ')}}`)
  for (const [idx, sec] of work.entries()) {
    const parent = out[out.length - 1]
    const label = classify(sec, sizeLabels, bodySize)
    // Une étiquette d'un autre type de partie (« CORPS » derrière « ENCOLURE ») est le début d'une vraie partie.
    const sameKind = sec.kind === parent?.kind || !PIECE_KINDS.has(sec.kind)
    // Une partie elle-même réservée à certaines tailles (« Size L à 5XL ») ne reçoit pas une suite qui vise toutes les
    // tailles : elle serait grisée pour les autres.
    const parentScoped = !!parent && resolveSizeScope(parent.title, sizeLabels).status !== 'none'
    if (label.type === 'none' || !parent || !PIECE_KINDS.has(parent.kind) || parent.ref || parent.noise || !sameKind || parentScoped) {
      out.push(sec)
      seen = new Set()
      continue
    }
    const title = bare(sec.title)
    let head
    if (label.type === 'scoped') {
      for (const s of label.sizes) seen.add(s)
      head = scopeNote(label.sizes)
    } else if (label.type === 'other') {
      const rest = sizeLabels.filter((l) => !seen.has(l))
      if (!seen.size || !rest.length) {
        warnings.push({ section: title })
        head = note(`**${title}**`)
      } else head = scopeNote(rest)
      seen = new Set()
    } else if (label.type === 'all') {
      seen = new Set()
      head = note(title)
    } else if (label.type === 'section') {
      seen = new Set()
      head = note(`**${title}**`)
    } else if (label.type === 'leadin') {
      head = note(`**${title}**`)
    } else {
      warnings.push({ section: title })
      head = note(`**${title}**`)
    }
    let steps = stepsOf(sec)
    const next = work[idx + 1]
    if (
      label.type === 'scoped' && label.sizes.length * 2 <= sizeLabels.length && next && !next.ref && !next.noise &&
      resolveSizeScope(work[idx - 1]?.title, sizeLabels).status === 'scoped' &&
      classify(next, sizeLabels, bodySize).type === 'none' && resolveScopeLabel(next.title, sizeLabels).type === 'none' &&
      resolveSizeScope(next.title, sizeLabels).status === 'none'
    ) {
      const cut = spillIndex(steps, label.sizes, sizeLabels)
      if (cut > 0 && (steps[cut].c || []).some((v) => perSize(v, sizeLabels.length))) {
        next.presteps = [...steps.slice(cut), ...stepsOf(next)]
        steps = steps.slice(0, cut)
      }
    }
    parent.presteps = [...stepsOf(parent), head, ...steps]
    parent.lines = [...parent.lines, ...sec.lines]
  }
  return { sections: out, warnings }
}
