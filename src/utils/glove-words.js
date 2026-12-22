// Mots-clés de gants, moufles et mitaines, par langue. Module PUR : aucun import, aucun
// alias, car il est chargé sous Node nu par le banc de mesure.
//
// Règles communes à tous les motifs :
// - ancrage Unicode `(?<!\p{L})…(?!\p{L})` avec le drapeau `u`, jamais `\b` seul (il est
//   aveugle aux lettres accentuées : « højre », « lewą », « vänster ») ;
// - insensibles à la casse, SANS drapeau `g` ni `y` : ils servent à des `.test()` répétés,
//   un `g` garderait `lastIndex` d'un appel à l'autre et rendrait le résultat instable.
//
// Mots à surveiller (mesurés ou connus, voir la spec gants et moufles) :
// - « mitten » signifie « au milieu » en allemand et en suédois (« Del 1 (ökningar och mitten) »,
//   un châle, a été mesuré). Le pluriel anglais « mittens » est sûr ; le singulier « mitten »
//   est écarté derrière une préposition ou une conjonction (och, und, in, im, der...).
// - « Hand » (ou « Main ») est un mot courant : il ne compte que comme titre ENTIER
//   (`WEAK_HAND_TITLE_RE`), jamais en sous-chaîne (« Main Color », « by hand », « Handle »).
// - « pouce » est aussi une unité de longueur : `THUMB_RE` l'écarte derrière un chiffre
//   (« 4 pouces », « 4-pouces »), sinon une jauge serait prise pour le pouce de la main.
// - « mitt » nu (suédois : « milieu ») et « want » nu (néerlandais : « parce que ») sont
//   exclus des mots forts ; seuls leurs pluriels ou une forme accolée à un côté passent.

const L = '(?<!\\p{L})'
const R = '(?!\\p{L})'

// Construit un motif ancré à partir d'une liste d'alternatives.
function anchored(alternatives) {
  return new RegExp(`${L}(?:${alternatives.join('|')})${R}`, 'iu')
}

// Un mot suffit à reconnaître un patron de gants.
export const STRONG_GLOVE_RE = anchored([
  // fr
  'moufles?', 'mitaines?', 'gants?',
  // en : « mitt » singulier seulement accolé à un côté
  'mittens', '(?<!(?:och|und|og|in|im|i|på|auf|zur|zum|von|vom|der|die|den|de)\\s)mitten', 'mitts', '(?:left|right)\\s+mitt', 'mitt\\s+(?:left|right)', 'gloves?',
  // de
  'fäustlinge?n?', 'handschuh(?:e|en)?',
  // es
  'manoplas?', 'guantes?', 'mit(?:ón|ones)',
  // it
  'guant[io]', 'muffol[ae]', 'manopol[ae]',
  // nl
  'wanten', 'handschoenen?',
  // da
  'luffer?', 'vanter?', 'handsker?',
  // no
  'votter', 'hansker?',
  // sv
  'vantar', 'vante', 'handsk(?:e|ar)',
  // fi
  'lapa(?:nen|set|sen)', 'kämmekäs', 'kämmekkäät', 'sormikas', 'sormikkaat',
  // pl : préfixes, suite de lettres tolérée (rękawiczki, rękawiczkach, mitenki…)
  'r[ęe]kawiczk\\p{L}*', 'r[ęe]kawic\\p{L}*', 'mitenk\\p{L}*',
])

// Titre ENTIER qui est le mot « main » (numérotation finale « (1) » et deux-points tolérés).
const WEAK_HAND_WORDS = [
  // fr
  '(?:la\\s+)?main', '(?:la\\s+)?paume',
  '(?:corps|haut|dessus|dos|creux)\\s+de\\s+la\\s+main',
  'mise\\s+en\\s+place\\s+de\\s+la\\s+main', 'finir\\s+la\\s+main',
  // en
  'hand', 'palm', '(?:back|top)\\s+of\\s+(?:the\\s+)?hand',
  // de
  'handfläche', 'handrücken',
  // es
  'mano', 'palma',
  // da, pl
  'hånd', 'dłoń',
].join('|')
export const WEAK_HAND_TITLE_RE = new RegExp(`^\\s*(?:${WEAK_HAND_WORDS})\\s*(?:\\(\\d+\\))?\\s*:?\\s*$`, 'iu')

// Le pouce : jamais derrière un chiffre (unité de longueur), composés tolérés (Daumenöffnung).
export const THUMB_RE = new RegExp(
  `(?<!\\d[\\s-]*)${L}(?:${[
    'pouces?', 'thumbs?', 'daumen\\p{L}*', 'pulgar(?:es)?', 'tommel\\p{L}*', 'peukalo\\p{L}*',
    'kciuk\\p{L}*', 'pollic[ei]', 'duim\\p{L}*', 'tumme\\p{L}*',
  ].join('|')})${R}`,
  'iu',
)

// Les doigts. « Fingerless » et « Fingering » (laine) sont écartés par l'ancrage de droite. Néerlandais
// au pluriel seulement : « Vinger » désigne les ailes en norvégien et en danois.
export const FINGERS_RE = anchored([
  'doigts?', 'index', 'majeur', 'annulaire', 'auriculaire',
  '(?:zeige|mittel|ring)?finger(?:s|n)?',
  'dedos?', 'sormet', 'palec', 'palce', 'palca', 'palców', 'dit[ao]', 'vingers', 'fingre', 'fingrar',
])

export const LEFT_RE = anchored([
  'gauches?', 'left', 'links', 'linke[nmrs]?', 'izquierd[oa]s?',
  'lew(?:a|y|e|ą|ej|ego)', 'venstre', 'vänster', 'vasen', 'vasemman', 'sinistr[ao]',
  'лев(?:ая|ый|ое|ую|ой)',
])

export const RIGHT_RE = anchored([
  'droite?s?', 'right', 'rechts', 'rechte[nmrs]?', 'derech[oa]s?',
  'praw(?:a|y|e|ą|ej|ego)', 'højre', 'høyre', 'höger', 'oikea', 'oikean', 'destr[ao]',
  'прав(?:ая|ый|ое|ую|ой)',
])

// Un titre qui nomme un côté, quel qu'il soit.
export const SIDE_RE = new RegExp(`${LEFT_RE.source}|${RIGHT_RE.source}`, 'iu')

// Un titre qui parle déjà des deux mains.
export const BOTH_RE = anchored([
  'les\\s+deux', 'ambas', 'ambos', 'los\\s+dos', 'las\\s+dos', 'both', 'beide[nrs]?',
  'entrambe', 'entrambi', 'ambedue', 'le\\s+due', 'begge', 'båda', 'molemmat', 'obie', 'oba', 'обе', 'оба',
])

// Gant de toilette : un linge en forme de gant, seul, qui ne va pas par paire.
export const WASH_GLOVE_RE = anchored([
  'gants?\\s+de\\s+toilette', '(?:wash(?:ing)?|bath)[\\s-]+(?:mitt|glove)s?', 'manoplas?\\s+de\\s+(?:baño|ducha)',
])

// Un vêtement est aussi dans le patron (ensemble) : ses manches, sa bordure ou son gousset ne
// sont pas des parties de main. « Manche » en mot entier : « Manchette » reste un poignet.
export const SLEEVE_TITLE_RE = anchored(['manches?', 'sleeves?', 'ärmel', 'ærmer?', 'mangas?', 'maniche', 'mouwen', 'ärmar'])
export const GARMENT_TITLE_RE = anchored([
  'col', 'encolure', 'boutonnage', 'button[\\s-]*bands?', 'neck(?:band|line)?', 'knopfleiste',
  'bonnets?', 'beanie', 'hat', 'mütze', 'gorro', 'czapka', 'pull(?:over)?', 'sweater', 'gilet', 'cardigan', 'strickjacke',
])
