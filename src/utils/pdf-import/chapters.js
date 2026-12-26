// Chapitres : un titre TRÈS au-dessus du corps (« Techniques » en 20 pt pour un corps de 9 pt)
// chapeaute des sous-titres écrits dans le corps du texte, détachés seulement par un blanc. Classés
// un par un, ces sous-titres ouvrent chacun leur section, ou pire une rubrique de l'aide-mémoire
// quand ils en portent un mot (« With yarn in front » → Fil). Règles pures, vocabulaire fermé : le
// titre ENTIER doit être le mot du chapitre. Mesuré sur 3122 PDF : la famille « Techniques » à
// 1,27 fois le corps est suivie du tricot lui-même (« Corps », « Empiècement »), d'où le seuil.
export const CHAPTER_RATIO = 1.45

// Pages d'explication : leurs titres sont propres à elles, un titre nettement plus grand suffit. À la
// taille du corps (six patrons français du corpus) le classement d'avant est gardé.
const GUIDE_RATIO = 1.3
const GUIDE_RE = new RegExp(
  '^(?:' +
  "how to (?:find|choose|pick|select) (?:your|the right|the correct) (?:size|gauge|tension|yarn)|" +
  "comment (?:trouver|choisir) (?:(?:votre|ta|la bonne) taille|(?:votre|ton|le bon) (?:[ée]chantillon|fil))|" +
  "(?:so )?(?:findest|w[äa]hlst) du (?:deine|die richtige) (?:gr[öo][ßs]+e|maschenprobe)|" +
  "c[óo]mo (?:encontrar|elegir) (?:tu|la) (?:talla|tensi[óo]n)(?: correcta)?|" +
  "(?:(?:different|other) )?yarn (?:alternatives|substitutes|substitutions?)|" +
  "(?:laines|fils) (?:de substitution|alternati(?:ves|fs))|(?:alternative garne|garnalternativen)|" +
  "(?:lanas|hilos) alternativ[ao]s" +
  ')$', 'i')

const CHAPTERS = [
  ['techniques', /^(?:(?:les\s+)?techniques?|t[ée]cnicas?|techniken|tecniche|technieken|teknikker|tekniker)$/i],
  ['fournitures', /^(?:what\s+(?:you|you'll|you’ll|you\s+will)\s+need|(?:you\s+will|you'll|you’ll)\s+need|ce\s+dont\s+(?:vous\s+avez|tu\s+as)\s+besoin|(?:vous\s+aurez|tu\s+auras)\s+besoin(?:\s+de)?|lo\s+que\s+(?:necesitas|necesitar[áa]s)|(?:qu[ée]\s+)?necesitas|(?:das|was)\s+(?:brauchst\s+du|du\s+brauchst)|das\s+wird\s+ben[öo]tigt)$/i],
  // Jamais « Tips » ou « Conseils » seuls : ces encarts restent des informations ({info}).
  ['tips', /^(?:tips\s+(?:and|&)\s+tricks|(?:conseils\s+(?:et|&)\s+astuces|astuces\s+(?:et|&)\s+conseils)|consejos\s+y\s+trucos|trucos\s+y\s+consejos|tipps\s+(?:und|&)\s+tricks|tips\s+(?:og|och|en)\s+tri(?:cks?|ks))$/i],
]

export function chapterTypeOf(title, ratio) {
  const t = String(title ?? '').trim().replace(/\s*:$/, '')
  if (ratio >= GUIDE_RATIO && GUIDE_RE.test(t)) return 'guide'
  if (!(ratio >= CHAPTER_RATIO)) return null
  return CHAPTERS.find(([, re]) => re.test(t))?.[0] ?? null
}

// Sous-titre d'un chapitre : ligne courte, sans fin de phrase ni étiquette « clé : texte », qui
// commence par une majuscule, « (Majuscule » ou un compte de côtes (« 3x3 ribbing »). Les étapes
// numérotées (« 1. … »), les entrées de glossaire (« BO = … ») et les phrases n'en sont pas.
const HEADING_START_RE = /^(?:\(?\p{Lu}|\d+\s*[x×/]\s*\d+\s+\p{L})/u
export function isChapterHeadingText(text) {
  const t = String(text ?? '').trim()
  return t.length >= 3 && t.length <= 60 && HEADING_START_RE.test(t) &&
    !/[.!?,;:…]$/.test(t) && !/:\s|=/.test(t) &&
    !/\d\s*(?:cm|mm|in)\b/.test(t)
}

// Pièces du vêtement et finitions : le tricot reprend, le chapitre est fini. Dans le doute on ferme :
// une technique prise pour une pièce garde sa section, une pièce prise pour une technique disparaît
// des étapes à cocher.
export const PIECE_KINDS = new Set([
  'corps', 'manche', 'encolure', 'finitions', 'bordure', 'tete', 'corpsrond', 'membre', 'oreille', 'museau', 'queue',
  'cotes', 'pointe', 'pied', 'talon', 'jambe', 'gousset', 'main', 'pouce', 'doigts', 'poignet',
])
// « through the back loop », « front post », « brin arrière » : une partie de maille, pas de vêtement.
const STITCH_PART_RE =
  /\b(?:back|front)\s+(?:loops?|posts?|cross|cables?|stitch(?:es)?)\b|\bbrins?\s+(?:avant|arri[èe]re)\b|\bhebras?\s+(?:delanteras?|traseras?)\b/gi
const RESTART_RE =
  /^(?:(?:the\s+|knitting\s+|crochet\s+)?(?:pattern|instructions?)|directions|explications?|r[ée]alisation|tutoriel|mod[èe]le|patron|(?:strick|h[äa]kel)?anleitung|instrucciones|patr[óo]n|elaboraci[óo]n)$/i
export const pieceText = (title) => String(title ?? '').replace(STITCH_PART_RE, ' ').trim()
// Le glossaire et le tableau des mesures aussi, sinon ils n'atteindraient jamais leur rubrique. Au-delà
// de cinq mots ce n'est plus le nom d'une pièce mais une étape d'une technique (« Finishing when
// the ribbing ends with a knit stitch ») : seul le tricot dessous décide alors. De même pour ce qui est
// destiné à une pièce (« Buttons for the front ») et, dans une page d'explication, pour une consigne de
// mesure (« Length of the sleeve ») : là, deux mots au plus.
//
// Bien des noms de technique portent un mot de vêtement (« Long-tail cast on », « Knit front and back »,
// « Pick up along the neck ») : le titre seul ne ferme alors ni Techniques ni Conseils. En deux mots
// (« Shoulder seam ») le nom reste celui d'une finition, sauf un nom de point (STITCH_NAME_RE).
const STITCH_NAME_RE =
  /\bstitch(?:es)?\b|\bafterthought\b|(?<!\p{L})c[ôo]tes\s+(?:anglaises|perl[ée]es|torses|plates)(?!\p{L})/iu
const TECHNIQUE_RE = new RegExp(
  '(?<!\\p{L})(?:' +
  'cast(?:ing)?[ -]?on|bind(?:ing)?[ -]?off|cast(?:ing)?[ -]?off|(?:in|de)creas(?:es?|ing)|seam(?:s|ing)?|sew(?:n|ing)?|' +
  'pick(?:ing)?[ -]?up|blocking|weav(?:e|ing)|knit|purl|cables?\\s+\\d+|graft(?:ing)?|kitchener|short[ -]rows?|' +
  'montage\\s+(?:[àa]|en|des?\\s+mailles|provisoire|tubulaire|italien)|rabattre|rabattage|augmentations?|diminutions?|' +
  'coutures?|coudre|rele(?:ver|v[ée]e?)|remont(?:er|[ée]e)|mailles?|blocage|rangs\\s+raccourcis|' +
  'montaje\\s+(?:de\\s+(?:cola|puntos)|provisional|tubular|italiano)|cerrar|aumentos?|disminuci(?:[óo]n|ones)|costuras?|coser|' +
  'recoger|levantar|bloqueo|puntos?|vueltas\\s+cortas|' +
  '(?:\\p{L}+)?anschlag(?:en)?|abketten|(?:ab|zu)nahmen?|(?:zusammen)?n[äa]hen|\\p{L}*naht|maschen?|spannen|verk[üu]rzte\\s+reihen' +
  ')(?!\\p{L})|\\((?:c\\d+[bf]|[kp]\\d?tog(?:\\s+tbl)?|(?!rs\\)|ws\\))[b-df-hj-np-tv-xz]{2,4})\\)$', 'iu')
export const isTechniqueName = (title) => STITCH_NAME_RE.test(title) || TECHNIQUE_RE.test(title)
const MEANT_FOR_RE = /\s(?:for|pour|f[üu]r|para)\s/i
export function endsChapter(title, kind, type) {
  const t = String(title ?? '').trim()
  const words = t.split(/\s+/).length
  if (type !== 'fournitures' && (STITCH_NAME_RE.test(t) || (words > 2 && TECHNIQUE_RE.test(t)))) return false
  return kind === 'abbr' || RESTART_RE.test(t) ||
    ((kind === 'mesures' || PIECE_KINDS.has(kind)) && !MEANT_FOR_RE.test(t) && words <= (type === 'guide' ? 2 : 5))
}

// Montage chiffré en tête de ligne (« Cast on 40 stitches », « 40 Maschen anschlagen »).
const CAST_ON_RE =
  /^(?:(?:cast\s+on|co|chain|ch|mont(?:er|ez)|monta(?:r)?|schlagen?\s+sie|schlage)\s+(\d+)|(\d+)\s*(?:maschen|m\.?)\s+anschlagen)/i
export const castOnCount = (text) => {
  const m = CAST_ON_RE.exec(String(text ?? '').trim())
  return m ? Number(m[1] || m[2]) : 0
}
// Le texte sous un sous-titre est-il du tricot ? Un rang juste dessous, un montage de dix mailles ou
// plus, un montage suivi de rangs, ou au moins trois rangs. Une technique expliquée en deux rangs après
// une phrase (« Double knitting ») ou un cordon de quatre mailles n'en est pas. `label` : le
// sous-titre finit par deux-points (« Work as follows: »), le rang juste dessous ne prouve alors rien.
// `technique` : le titre nomme une technique (« Provisional cast on »), son montage est un exemple.
export function looksLikeKnitting(texts, isRow, { label = false, technique = false } = {}) {
  const rows = texts.filter(isRow).length
  const cast = Math.max(0, ...texts.map(castOnCount))
  return (!label && texts.length > 0 && isRow(texts[0])) || (!technique && cast >= 10) || (cast > 0 && rows > 0) || rows >= 3
}

// Fournitures : l'étiquette qui commence un paragraphe dit à quelle rubrique il va. `ref` null : ce
// n'est pas une étiquette connue (« Blue version: », « Ribbing (1x1): 21 sts »), le paragraphe suit le
// précédent. Sans deux-points, seul un sous-titre de trois mots au plus compte (« Other necessities »).
const SUPPLY_REFS = new Set(['fil', 'echantillon', 'aiguilles', 'materiel'])
const SUPPLY_TIP_RE = /^(?:tips?|astuces?|conseils?|consejos?|trucos?|tipps?)$/i
const SUPPLY_OTHER_RE =
  /^(?:buttons?|boutons?|botones|kn[öo]pfe|(?:other|additional)\s+(?:necessities|materials|supplies|tools|notions|equipment)|autres?\s+(?:fournitures?|mat[ée]riel|accessoires?)|otros\s+(?:materiales|accesorios|[úu]tiles)|(?:sonstiges|weiteres)(?:\s+(?:zubeh[öo]r|material))?)$/i
export function supplyRefOf(text, kindForTitle) {
  const t = String(text ?? '').trim()
  const m = /^([^:]{2,40}?)\s*:(?:\s|$)/.exec(t)
  if (!m && (t.split(/\s+/).length > 3 || !isChapterHeadingText(t))) return null
  const label = m ? m[1] : t
  if (m && SUPPLY_TIP_RE.test(label)) return 'tips'
  if (SUPPLY_OTHER_RE.test(label)) return 'materiel'
  const kind = kindForTitle(label)
  return SUPPLY_REFS.has(kind) ? kind : null
}
