// Exemplaires d'une section répétable (paire de chaussettes, manches, pétales...).
// Pur JS, imports relatifs seulement (importé par reader.js, qui tourne sous Node nu).
import { sectionKind, isRepeatable, isPaired, canWorkSimultaneously, copyRunGroup, SIMULTANEOUS_KINDS, HAND_KINDS } from './section-kinds'
import { SIDE_RE, LEFT_RE, RIGHT_RE, BOTH_RE, STRONG_GLOVE_RE, WASH_GLOVE_RE, SLEEVE_TITLE_RE, GARMENT_TITLE_RE } from './glove-words'

export const MAX_COPIES = 99

export function copiesOf(sec) {
  const n = Math.trunc(Number(sec?.copies))
  if (!Number.isFinite(n) || n < 1) return 1
  if (!isRepeatable(sectionKind(sec))) return 1
  return Math.min(n, MAX_COPIES)
}

// Technique du projet pour une section : simultané seulement si le projet l'a choisi (`mode`,
// `readerState.copyMode`) et que la section s'y prête (chaussette à 2 exemplaires). Le mode
// n'est plus porté par la section (spec 2026-10-05).
export function copyModeOf(sec, mode) {
  return mode === 'simultaneous' && canWorkSimultaneously(sectionKind(sec), copiesOf(sec)) ? 'simultaneous' : 'sequential'
}

// Ce qu'on dit d'une section répétée (« 2 exemplaires, en même temps ») ; null à 1. Sans `mode`
// (aperçu d'un patron hors projet), jamais « en même temps ».
export function copiesSummary(sec, mode) {
  const n = copiesOf(sec)
  return n > 1 ? { n, together: copyModeOf(sec, mode) === 'simultaneous' } : null
}

// Parties de chaussette que concerne la technique du projet (chaussette à 2 exemplaires).
export function sockPairSections(sections) {
  return (sections || []).filter((s) => canWorkSimultaneously(sectionKind(s), copiesOf(s)))
}

// Sections qui changent d'exemplaire ensemble en séquentiel (ordre du patron) : une chaussette
// entière, puis l'autre (parties de chaussette à 2 exemplaires, même non voisines) ; une main
// entière, puis l'autre (parties de main au MÊME nombre d'exemplaires que `sec`). Groupes séparés ;
// une section hors groupe, à 1 exemplaire, ou de côté (autre nombre d'exemplaires) n'en fait pas
// partie. Les mains restent hors de SIMULTANEOUS_KINDS : jamais « en même temps ».
export function copyRunSections(sections, sec) {
  const group = copyRunGroup(sectionKind(sec))
  const n = copiesOf(sec)
  if (!group || n < 2) return [sec]
  if (group === 'chaussette') {
    const socks = sockPairSections(sections)
    return socks.some((s) => s.id === sec.id) ? socks : [sec]
  }
  return (sections || []).filter((s) => copyRunGroup(sectionKind(s)) === group && copiesOf(s) === n)
}

// Vue { done, counters } de l'exemplaire `c` (1-based). Mêmes ids d'étape (`sec#i`)
// pour tous les exemplaires : seul le conteneur change.
export function copyView(state, c) {
  if (c <= 1) return { done: state?.done || {}, counters: state?.counters || {} }
  const s = state?.copyState?.[c]
  return { done: s?.done || {}, counters: s?.counters || {} }
}

export function withCopyView(state, c, view) {
  if (c <= 1) return { ...state, done: view.done, counters: view.counters }
  return { ...state, copyState: { ...state?.copyState, [c]: { done: view.done, counters: view.counters } } }
}

export function activeCopyOf(state, sec) {
  const n = Number(state?.activeCopy?.[sec?.id])
  return Number.isInteger(n) && n >= 1 && n <= copiesOf(sec) ? n : 1
}

export function laggingCopy(doneCounts) {
  let best = 0
  doneCounts.forEach((n, i) => { if (n < doneCounts[best]) best = i })
  return best + 1
}

// Simultané, compteur de répétitions d'une étape (`values[i]` : compteur de l'exemplaire i + 1).
// « + » vise l'exemplaire au compteur le plus bas (le premier à égalité) ; « − » celui au compteur
// le plus haut (le dernier à égalité), inverse exact de « + » : un « − » défait le dernier « + ».
export function counterCopy(values, delta) {
  if (delta >= 0) return laggingCopy(values)
  let best = 0
  values.forEach((n, i) => { if (n >= values[best]) best = i })
  return best + 1
}

// Id d'étape porté par l'appui de la notification : nu pour l'exemplaire 1 (même charge qu'avant
// les exemplaires), `<id>@<c>` pour c >= 2. Le natif le transporte comme une chaîne opaque.
export function copyStepId(id, c) {
  return c > 1 ? `${id}@${c}` : id
}

export function parseCopyStepId(raw) {
  const m = typeof raw === 'string' ? /^(.*)@(\d+)$/.exec(raw) : null
  const c = m ? Number(m[2]) : 1
  return m && c >= 2 ? { stepId: m[1], copy: c } : { stepId: raw, copy: 1 }
}

// Patron de gants, moufles ou mitaines ? Deux critères, un seul suffit : (A) un titre de section
// porte un mot fort de gant (quel que soit le type de la section), ou (B) au moins 2 types
// distincts parmi main, pouce et doigts (`poignet` ne compte pas : il est requalifié depuis
// `bordure`). Sert aussi à l'outil de mesure du corpus. Idempotent sur la sortie d'applyPairedDefaults.
const GLOVE_SIGNAL_KINDS = ['main', 'pouce', 'doigts']
export function isGlovePattern(sections) {
  const list = (sections || []).filter((s) => !WASH_GLOVE_RE.test(String(s?.title || '')))
  if (list.some((s) => STRONG_GLOVE_RE.test(String(s?.title || '')))) return true
  return new Set(list.map((s) => sectionKind(s)).filter((k) => GLOVE_SIGNAL_KINDS.includes(k))).size >= 2
}

// Un ensemble (moufles et pull, moufles et bonnet) : rien ne dit à quoi appartient une bordure.
// Dans le doute, rien n'est requalifié (un x2 manquant vaut mieux qu'un faux).
function hasGarment(sections) {
  return sections.some((s) => {
    const k = sectionKind(s)
    const title = String(s.title || '')
    return k === 'encolure' || k === 'boutonniere' || (k === 'manche' && SLEEVE_TITLE_RE.test(title)) || GARMENT_TITLE_RE.test(title)
  })
}

// Défaut à 2 exemplaires pour les types qui vont par paire (import, pur, ne mute pas).
// Jamais de copyMode ; une section qui a déjà `copies` reste intacte. Manche, membre, oreille et
// jambe sont doublés, même à plusieurs sections du même type (« Manches », « Poignets des
// manches »), sauf si le titre nomme un côté (`SIDE_RE` : « Manche gauche » / « Manche droite »,
// la paire est déjà écrite en deux sections). Les autres types chaussette, seulement avec au moins
// 3 types chaussette distincts dans le patron (écarte « Pointe du nez », les « Pieds » d'un hibou).
// Dans ce même patron de chaussettes, une `bordure` (Côtes, Cuff...) est le bord-côtes de la
// chaussette : requalifiée en `cotes`.
// Parties de main (main, pouce, doigts, poignet) : doublées seulement dans un patron de gants
// (`isGlovePattern`). Dans un patron de gants qui n'est pas aussi un patron de chaussettes,
// `bordure` et `manche` deviennent `poignet`, `gousset` devient `pouce`, sauf si le patron
// contient aussi un vêtement (`hasGarment`). Un titre « les deux »
// n'est pas doublé (parties de main seulement). Si le patron écrit la paire en entier (une section
// `main` côté gauche ET une côté droit), seules les parties de main situées avant la première qui
// nomme un côté sont doublées (le tronc commun précède les variantes).
const PAIRED_ANYWHERE = ['manche', 'membre', 'oreille', 'jambe']
const HAND_REQUALIFY = { bordure: 'poignet', manche: 'poignet', gousset: 'pouce' }
export function applyPairedDefaults(sections) {
  const sockKinds = new Set(sections.map((s) => sectionKind(s)).filter((k) => SIMULTANEOUS_KINDS.includes(k)))
  const isSockPattern = sockKinds.size >= 3
  const glove = isGlovePattern(sections)
  let list = sections
  if (isSockPattern) {
    list = sections.map((s) => (sectionKind(s) === 'bordure' ? { ...s, kind: 'cotes' } : s))
  } else if (glove && !hasGarment(sections)) {
    list = sections.map((s) => (HAND_REQUALIFY[sectionKind(s)] ? { ...s, kind: HAND_REQUALIFY[sectionKind(s)] } : s))
  }
  const title = (s) => String(s.title || '')
  const mains = list.filter((s) => sectionKind(s) === 'main')
  const pairWritten = mains.some((s) => LEFT_RE.test(title(s)) && !RIGHT_RE.test(title(s)))
    && mains.some((s) => RIGHT_RE.test(title(s)) && !LEFT_RE.test(title(s)))
  const firstSide = pairWritten ? list.findIndex((s) => HAND_KINDS.includes(sectionKind(s)) && SIDE_RE.test(title(s))) : -1
  return list.map((s, i) => {
    const k = sectionKind(s)
    if (s.copies != null || !isPaired(k) || SIDE_RE.test(title(s))) return s
    if (HAND_KINDS.includes(k)) {
      if (!glove || BOTH_RE.test(title(s)) || (firstSide >= 0 && i > firstSide)) return s
      return { ...s, copies: 2 }
    }
    const ok = PAIRED_ANYWHERE.includes(k) || isSockPattern
    return ok ? { ...s, copies: 2 } : s
  })
}
