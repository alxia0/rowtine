// Règle pure : un paragraphe « Mot: texte… » ouvre-t-il une section de travail ?
// (Toe, Foot, Heel, Leg, Cuff, et leurs équivalents français, espagnols, allemands.)
// Quatre conditions, toutes requises :
//  1. un vrai blanc de paragraphe avant la ligne (>= 1,8 x le pas modal) ;
//  2. un préfixe d'UN seul mot (un trait d'union au plus, « Bord-côte ») suivi de « : » et
//     d'au moins 50 caractères de texte. Une seule espace (ordinaire, insécable U+00A0 ou fine
//     insécable U+202F) est tolérée avant « : », comme l'écrit la typographie française ;
//  2 bis. TABLE FERMEE mot -> kind (PART_KINDS), casse indifférente : les parties de chaussette
//     en anglais, français, espagnol et allemand. Les autres mots (Body/Sleeve, Corps, Manches,
//     Côtes, Yarn:, Size:, Pattern:, DOS:, DEVANT:, etc.) sont des libellés de données ou des
//     intitulés, pas des débuts de section : faux positifs DROPS. Pour les mots anglais la valeur
//     est null : le kind vient de kindForTitle (Leg reste « membre »). Pour les autres langues
//     le kind est porté par la table, car kindForTitle ne connaît pas Puntera, Talón, Spitze,
//     Ferse... et l'étendre changerait le classement de tous les titres du corpus (« Spitze »
//     veut aussi dire dentelle, « Pie » existe dans des titres anglais). Voir le plan
//     « sections par mot-clé dans les autres langues » ;
//  3. le kind n'est pas dans NON_WORK_KINDS et n'est pas 'info' (un Tip: est une remarque) ;
//  4. on n'est pas déjà dans une section de référence.
// Le texte est comparé en forme NFC ; la ligne stockée par l'appelant reste verbatim.
import { kindForTitle } from './segment'
import { NON_WORK_KINDS } from './steps'

const OPENER_RE = /^(\p{L}+(?:-\p{L}+)?)[ \u00A0\u202F]?:\s+(\S.{49,})$/u
const PART_KINDS = new Map([
  // anglais : kind lu par kindForTitle (comportement d'origine)
  ['toe', null],
  ['foot', null],
  ['heel', null],
  ['leg', null],
  ['cuff', null],
  // français
  ['pointe', 'pointe'],
  ['pied', 'pied'],
  ['talon', 'talon'],
  ['jambe', 'jambe'],
  ['tige', 'jambe'],
  ['bord-côte', 'bordure'],
  // espagnol
  ['puntera', 'pointe'],
  ['pie', 'pied'],
  ['talón', 'talon'],
  ['caña', 'jambe'],
  ['puño', 'bordure'],
  // allemand
  ['spitze', 'pointe'],
  ['fuß', 'pied'],
  ['ferse', 'talon'],
  ['schaft', 'jambe'],
  ['bündchen', 'bordure'],
])
const GAP_FACTOR = 1.8
const REMARK_KIND = 'info'

export function keywordSectionStart(text, ctx) {
  const { gapBefore, modalPitch, inRefSection } = ctx
  if (!(gapBefore >= GAP_FACTOR * modalPitch)) return null
  const m = OPENER_RE.exec(String(text).normalize('NFC'))
  if (!m) return null
  const word = m[1].toLowerCase()
  if (!PART_KINDS.has(word)) return null
  const kind = PART_KINDS.get(word) ?? kindForTitle(m[1])
  if (!kind || NON_WORK_KINDS.has(kind) || kind === REMARK_KIND) return null
  if (inRefSection) return null
  return { title: m[1], kind }
}
