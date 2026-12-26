// Cœur PUR de l'import local : pages de lignes typées → { pattern, reader, warnings,
// confidence, stats }. Aucune dépendance pdfjs/DOM → testable et exécutable sous Node.
import { validateReader, isSingleSize } from '../reader'
import { normalizeReaderForSave } from '../reader-edit'
import { applyPairedDefaults } from '../section-copies'
import { segmentSections, detectTitle, kindForTitle, GENERIC_COVER_TITLE_RE, sectionHasRowLine, ROW_START_RE, isTitleLine, modalBodySize } from './segment'
import { restoreSpacedTitle } from './spaced-title'
import { detectSizeLabels, findSizeVectors, applySizeVectors, isNumberRangeLine } from './sizes'
import { linesToSteps, isRemarkLabel } from './steps'
import { extractReference, execAbbrLine } from './reference'
import { computeConfidence } from './confidence'
import { computeBlocking, countMultiColPages } from './blocking'
import { stripBoilerplate, noiseKind } from './boilerplate'
import { reflowLines } from './reflow'
import { detectGerman } from './lang-detect'
import { consumeEaseHintLine } from './ease'
import { readColumnGlossary } from './glossary-columns'
import { groupSymbolZoneSections } from './symbol-zone-sections'
import { readSizeGrids } from './size-grid'
import { castOnCount, PIECE_KINDS } from './chapters'
import { sectionScope, resolveSizeScope, resolveChartScope, spillIndex } from './size-scope'
import { attachScopeSections } from './scope-attach'
import { joinSplitChartTitles, takeChartPages, insertChartPages } from './chart-headings'
import { attachRowCounts, stripCountMarks } from './row-counts'
import { W, WARNING_CODES } from '../pattern-md/warning-codes'

// Rubrique de référence (sec.ref) → clé du libellé affiché (warnings.blockName.*). `techniques`
// en est absente à dessein : ses tutoriels portent légitimement des « Row 1 (RS) : … ».
const WORK_REF_BLOCK_KEYS = {
  mesures: 'sizeTable',
  echantillon: 'gauge',
  aiguilles: 'needles',
  fil: 'yarn',
  materiel: 'materials',
  abbr: 'abbr',
}

// Légende de diagramme collée en une ligne (Croissant Sweater, bug 9) : « …Purl.RS: Purl. WS: Knit.
// Transfer 3 sts … DPNTransfer 3 sts … DPNM1LM1LpM1RpM1RK1, then place marker ». Le PDF range chaque
// entrée de la légende dans une cellule, l'extraction les recolle sans espace. On coupe (sans perdre un
// caractère) : avant « RS: »/« WS: » collé à un point ou à une minuscule ; avant « Transfer » collé à
// ce qui précède ; avant une clé de la table d'abréviations du patron collée à la précédente (la plus
// longue d'abord : « M1Lp » avant « M1L »). La table du patron sert de liste, pas de liste figée.
// Ne doit PAS attraper : « Transferred sts » (Transfer doit être suivi d'une espace), « RSS » ni un mot
// courant (une clé n'est coupée que précédée d'une majuscule, d'un chiffre, d'un point ou d'une clé
// déjà vue, jamais au milieu d'un mot en minuscules ; une clé d'une lettre exige un chiffre derrière ; une clé en
// minuscules (« ret », « lm », « end » des patrons FR/ES/DA) n'est jamais coupée : « Dret », « 1lm »).
// Appelée seulement pour les sections de kind « diagramme ».
export function splitGluedLegend(text, abbrKeys = []) {
  const keys = abbrKeys
    .filter((k) => /^[A-Z][A-Za-z0-9]*$/.test(k))
    .sort((a, b) => b.length - a.length)
  const cuts = new Set()
  for (const m of text.matchAll(/(?<=[.a-z])[RW]S:/g)) cuts.add(m.index)
  for (const m of text.matchAll(/(?<=\S)Transfer(?= )/g)) cuts.add(m.index)
  // Clé reconnue en i. Une clé d'une lettre exige un chiffre derrière ; une clé plus longue ne
  // doit être suivie ni d'une minuscule ni d'une majuscule qui prolonge un mot en capitales
  // (« stay.RSS » : RS suivi de S n'est pas la clé RS) : une majuscule derrière n'est admise que
  // si une autre clé commence là (chaîne « M1LM1R »).
  const keyAt = (i) => keys.find((key) => {
    if (!text.startsWith(key, i)) return false
    const next = text[i + key.length] || ''
    if (key.length === 1) return /\d/.test(next)
    if (/[a-z]/.test(next)) return false
    return !/[A-Z]/.test(next) || keyAt(i + key.length) !== undefined
  })
  let chainEnd = -1
  for (let i = 0; i < text.length; i += 1) {
    const k = keyAt(i)
    if (!k) continue
    const prev = text[i - 1]
    // Une clé d'une lettre n'est jamais coupée derrière une majuscule (« SSK2tog », « SK2P » : le
    // K est le milieu d'une abréviation, pas une entrée) ; derrière un chiffre, un point, une
    // parenthèse ou une clé de la chaîne, oui.
    const after = k.length === 1 ? /[0-9.)]/ : /[A-Z0-9.)]/
    if (i > 0 && prev !== ' ' && (i === chainEnd || after.test(prev))) cuts.add(i)
    chainEnd = i + k.length
    i = chainEnd - 1
  }
  const out = []
  let from = 0
  for (const c of [...cuts].sort((a, b) => a - b)) {
    if (c > from) { out.push(text.slice(from, c)); from = c }
  }
  out.push(text.slice(from))
  return out
}

// Numéros d'axe collés sous un diagramme (Croissant Sweater, bug 9) : « 5352…321 » ou « 2726…432 1 »,
// les numéros de rang/colonne du schéma, lus d'un seul tenant. Reconnus par leur forme : une suite
// d'entiers strictement consécutifs (croissante ou décroissante), d'au moins 9 termes, espaces
// permis. Ne doit PAS attraper une année (« 2024 »), une courte suite (« 1 2 3 4 5 6 7 8 ») ni un
// numéro isolé. N'est appliquée qu'aux sections de kind « diagramme » : la même ligne dans une
// section de travail reste intacte.
const AXIS_MIN_TERMS = 9
export function isAxisNumberLine(text) {
  if (!/^\d[\d\s]*$/.test(text.trim())) return false
  const digits = text.replace(/\s+/g, '')
  if (digits.length < AXIS_MIN_TERMS) return false
  // Le premier terme a 1 à 3 chiffres ; la suite est alors imposée (±1), on teste les deux sens.
  for (let len = 1; len <= 3 && len < digits.length; len += 1) {
    for (const dir of [1, -1]) {
      let cur = Number(digits.slice(0, len))
      if (String(cur).length !== len) continue // zéro de tête
      let pos = len
      let terms = 1
      while (pos < digits.length) {
        cur += dir
        const str = String(cur)
        if (cur < 0 || !digits.startsWith(str, pos)) break
        pos += str.length
        terms += 1
      }
      if (pos === digits.length && terms >= AXIS_MIN_TERMS) return true
    }
  }
  return false
}

const ROW_OR_REP = (st) => !st.note && !st.chart
// Une remarque étiquetée (isRemarkLabel) est une ligne classée avec SUCCÈS par le moteur :
// pour la confiance, elle compte comme structurée (numérateur ET dénominateur), exactement
// comme avant que REMARK_LABEL_RE ne la reclasse en note — sinon elle fait chuter le
// stepScore alors qu'elle est correctement classée. Le flag `note: true` du step, lui,
// reste inchangé : seul le calcul de confiance est concerné.
const STRUCTURED_FOR_CONFIDENCE = (st) => ROW_OR_REP(st) || (st.note && isRemarkLabel(st.t))

// Extrait l'auteur d'une ligne (« X | Hobbii Design » ou « Design : X ») et NETTOIE
// le préfixe éditorial « Design: » quand la ligne « | Hobbii Design » le porte en tête
// (« Design: Libère tes mailles | Hobbii Design » → « Libère tes mailles | Hobbii Design »),
// pour coller au format des références (« Miss Beetle | Hobbii Design »). Renvoie null sinon.
// Préfixes éditoriaux de conception, forme « <préfixe> : X » (multilingue) : anglais
// « Design(er): », fr « Conception : », es « Diseño: », it « Progetto: », nl « Ontwerp: ».
const DESIGN_PREFIX_COLON = '(?:[a-z]+ and )?design(?:er)?|conception|dise[ñn]o|progetto|ontwerp|entwurf'
// Forme « <verbe> <connecteur> X » (multilingue) : fr « Conçu par », es « Diseñado por »,
// it « Progettato da », nl « Ontworpen door », de « Entworfen von », da/no « Designet af/av ».
const DESIGN_PREFIX_BY = 'designed by|design by|con[çc]u par|dise[ñn]ado por|progettato da|ontworpen door|entworfen von|designet a[fv]'
// Libellé SEUL sur sa ligne (« Designer: »), le nom tenant sur la ligne suivante (page des crédits).
const AUTHOR_LABEL_ONLY_RE = new RegExp('^(?:' + DESIGN_PREFIX_COLON + ')\\s*:\\s*$', 'i')
// Nom de personne nu : 2 à 4 mots en majuscule initiale, sans chiffre ni ponctuation de phrase.
const BARE_PERSON_NAME_RE = /^\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+){1,3}$/u
// « Design: » peut aussi annoncer le point ou la partie qui suit (« Stockinette Stitch », « Back Panel »).
const STITCH_WORD_RE =
  /(?<!\p{L})(?:stitch|stockinette|garter|ribbing|jersey|points?|puntos?|masch(?:en?)|\p{L}*muster)(?!\p{L})|^(?:glatt|kraus)\s/iu
// Pure. Renvoie l'auteur quand `line` est un libellé seul et `next` un nom nu, sinon null.
export function parseAuthorLabelPair(line, next) {
  if (!AUTHOR_LABEL_ONLY_RE.test(String(line ?? '').trim())) return null
  const n = String(next ?? '').trim()
  if (n.length > 40 || !BARE_PERSON_NAME_RE.test(n)) return null
  return STITCH_WORD_RE.test(n) || kindForTitle(n) ? null : n
}
const DESIGN_STRIP_RE = new RegExp('^(?:' + DESIGN_PREFIX_COLON + ')\\s*:\\s*', 'i')
const DESIGN_CAPTURE_RE = new RegExp(
  '^(?:(?:' + DESIGN_PREFIX_COLON + ')\\s*:\\s*|(?:' + DESIGN_PREFIX_BY + ')\\s+)(.{2,70})$',
  'i',
)
// Pied de page « … Hobbii Design, <Nom> » : la designer nommée APRÈS « Hobbii Design, »
// (ex. « Tajo - Hobbii Design, Stina Frigaard »). Non ancré (peut être en pied). « Hobbii
// Design » gardé en casse exacte (marque) ; le nom commence par une majuscule. Capturé en
// NON-greedy jusqu'à la fin de ligne OU jusqu'à une suite « - Copyright … » : PDF réel
// « Metorit » (es), pied de page complet « Metorit - Hobbii Design, Sys Fredens -
// Copyright © 2020   Página 1 » — le nom n'est PAS en fin de ligne (mention copyright +
// numéro de page après), un ancrage `$` seul ne matchait jamais cette forme réelle.
const HOBBII_COMMA_RE = /Hobbii Design,\s*([A-ZÀ-Ÿ][A-Za-zÀ-ÿ'’.\- ]{1,38}?)(?:\s*-\s*[Cc]opyright\b|\s*$)/
// 3e VARIANTE du même bug (paliers 4/6 déjà patchés PONCTUELLEMENT sur ce symptôme, sans
// jamais toucher à l'exigence littérale « Hobbii Design, » ci-dessus) : PDF réel « Knitted
// Crown Headband » (es) — pied de page « Hobbii Friends - My Favourite Stitches, Katharina
// Müller - Copyright © 2021   Página 1 ». Le nom de collection avant la virgule N'EST PAS
// « Hobbii Design » (c'est un sous-label arbitraire, « Hobbii Friends - My Favourite
// Stitches » ici) → HOBBII_COMMA_RE ne matche jamais, quel que soit son plafond/ancrage.
// GÉNÉRALISATION RÉELLE (pas un 4e nom en dur) : on accepte n'importe quel texte de
// collection avant la virgule — seul le motif fixe « - Copyright » sert d'ancrage anti-faux-
// positif (vérifié sur 87 pieds de page « Copyright » réels échantillonnés dans le corpus :
// zéro faux positif, la quasi-totalité des lignes sans virgule+nom+Copyright n'ont soit pas
// de virgule du tout, soit pas de nom propre après). Contrairement à HOBBII_COMMA_RE, la fin
// de ligne seule (sans « - Copyright ») N'EST PAS acceptée ici : sans le nom de marque connu
// « Hobbii Design » comme garde-fou, une simple fin de ligne serait un ancrage bien trop
// faible (n'importe quelle ligne « texte, Mot Capitalisé » y matcherait). Le nom de
// collection écarté est du bruit d'édition (comme pour HOBBII_COMMA_RE) ; PAS de suffixe
// « | Hobbii Design » fabriqué ici (la marque réelle n'est pas forcément Hobbii Design) —
// cf. réf. oracle de référence `-ideal.md` du corpus : `author: Katharina Müller`, sans suffixe.
const GENERIC_COMMA_COPYRIGHT_RE = /,\s*([A-ZÀ-Ÿ][A-Za-zÀ-ÿ'’.\- ]{1,38}?)\s*-\s*[Cc]opyright\b/
// 5e forme, PDF réel Mia Cardigan (English) v1.1 : « © Coco Amour Knitwear 2025 – all
// rights reserved. » — la marque n'apparaît NULLE PART ailleurs en texte normal (le
// bandeau de couverture est interlettré, cf. detectTitle), donc sans cette variante
// l'auteur est perdu pour de bon (perte de contenu, pas cosmétique).
// Trois ancrages contre les faux positifs, mesurés sur le corpus :
// le symbole ©, un nom propre commençant par une MAJUSCULE, et une ANNÉE à 4 chiffres
// juste après. Une fin de ligne nue n'est PAS acceptée : sans l'année, « © tous droits
// réservés » capterait « tous droits réservés ».
const COPYRIGHT_BRAND_RE = /©\s*([A-ZÀ-Ÿ][A-Za-zÀ-ÿ'’.&\- ]{1,38}?)\s+(?:19|20)\d{2}\b/
// Garde anti-faux-positif trouvee en balayant le corpus REEL (3234 PDF, pas seulement
// l'echantillon de 120) : PDF « Ivy Sweater Schematics », ligne « Mette Wendelboe Okkels
// ©COPYRIGHT 2025 » — le vrai nom est AVANT le ©, et sans garde COPYRIGHT_BRAND_RE captait
// le mot « COPYRIGHT » lui-meme comme s'il etait la marque (mefiant : le mot suit tous les
// ancrages du commentaire ci-dessus — majuscule, immediatement apres ©, annee derriere).
// ELARGIE en revue (meme mecanisme, mots voisins « All Rights Reserved », « No Commercial
// Use » : chacun suit exactement les memes trois ancrages sans etre un nom). Liste FERMEE
// de mots legaux generiques, 4 langues du projet (fr/en/es/de) — une source reelle par mot :
// - copyright : le bug initial mesure sur ce PDF (ci-dessus).
// - all, rights, reserved : boilerplate.js:9 (`all rights reserved`), deja verifiee sur le
//   corpus par le filtre de bruit d'edition de ce meme module.
// - no, commercial, use : formule « No Commercial Use » citee en revue de code, meme
//   mecanisme que COPYRIGHT (les 3 mots suivent les ancrages sans etre un nom).
// - tous, droits, réservé(e)(s) : ligne REELLE du corpus « Hobbii.fr - Copyright © 2019 -
//   Tous droits réservés » (anti-faux-positif deja couvert par GENERIC_COMMA_COPYRIGHT_RE,
//   cf. mdlab-engine.spec.js).
// - todos, los, derechos, reservado(s) : boilerplate.js:9 (`todos los derechos`), deja
//   verifiee sur le corpus.
// - alle, rechte, vorbehalten : boilerplate.js:9 (`alle rechte vorbehalten`), deja verifiee
//   sur le corpus.
// Critere : la capture est ecartee SEULEMENT si TOUS ses mots sont dans cette liste (la
// ponctuation type « & » est ignoree, pas comptee comme mot). Un seul mot generique ne
// suffit PAS a ecarter une marque reelle qui le contient (« Rights & Stitches » garde son
// mot « Stitches » hors liste ; « Design Studio » n'a aucun mot dans la liste).
const GENERIC_LEGAL_WORDS = new Set([
  'copyright',
  'all', 'rights', 'reserved',
  'no', 'commercial', 'use',
  'tous', 'droits', 'réservé', 'réservée', 'réservés', 'réservées',
  'todos', 'los', 'derechos', 'reservado', 'reservados',
  'alle', 'rechte', 'vorbehalten',
])
function isGenericLegalPhrase(s) {
  const words = (s.match(/\p{L}+/gu) || []).map((w) => w.toLowerCase())
  return words.length > 0 && words.every((w) => GENERIC_LEGAL_WORDS.has(w))
}

const COPYRIGHT_NAME_RE =
  /^©(\p{Lu}[\p{L}'’-]+)\s+(\p{Lu}[\p{L}'’-]+)(?:\s+@?\p{L}[\p{L}\d_.]*)?(?:\s+\d{1,3})?\s*$/u

// Titre de repli tiré du nom de fichier : séparateurs (_ . -) en espaces, suffixe de révision ou de
// date retiré (« _Revised_October_6th », « _v2 », « _final », « _2024-03-12 »), mots TOUT EN
// MAJUSCULES passés en initiale majuscule. Ne vide jamais le nom (un seul mot de révision est gardé).
// Le moteur ne peut pas inventer une espace dans « cablesweater » : le mot reste tel quel.
const REVISION_WORD_RE = /^(?:revised|revision|rev|updated|update|final|version|v\d+(?:\.\d+)*)$/i
const DATE_WORD_RE = /^(?:\d+(?:st|nd|rd|th)?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/i
const YEAR_RE = /^(?:199\d|20\d\d)$/
export function cleanFileNameTitle(fileName) {
  const raw = String(fileName || 'Patron').replace(/\.pdf$/i, '').replace(/[_.-]+/g, ' ').trim()
  let words = raw.split(/\s+/).filter(Boolean)
  const cut = words.findIndex((w, i) => i > 0 && REVISION_WORD_RE.test(w))
  if (cut > 0) words = words.slice(0, cut)
  // Les nombres de fin ne partent qu'avec un mois ou une année : seuls, c'est le numéro du patron
  // (« drops-231-12 », « Bonnet_3 »).
  let end = words.length
  while (end > 1 && DATE_WORD_RE.test(words[end - 1])) end -= 1
  if (words.slice(end).some((w) => /^\p{L}/u.test(w) || YEAR_RE.test(w))) words = words.slice(0, end)
  const out = words
    .map((w) => (w.length > 1 && w === w.toUpperCase() && /\p{L}/u.test(w) ? w[0] + w.slice(1).toLowerCase() : w))
    .join(' ')
  return out || 'Patron'
}

// Premier mot d'une phrase de prose après « Designed by » (« by hand », « by the author »…).
const PROSE_FIRST_WORD_RE = /^(?:hands?|the|an?|our|this|these|my|me|us|you|scratch|mano|manos|main|mains|hand|handarbeit|nosotros|nous|uns|wir)$/i

export function parseAuthorLine(text) {
  const t = String(text ?? '')
  const pipe = /^(.{2,70}?)\s*\|\s*Hobbii Design\s*$/i.exec(t)
  if (pipe) return t.trim().replace(DESIGN_STRIP_RE, '')
  const colon = DESIGN_CAPTURE_RE.exec(t)
  if (colon) {
    let x = colon[1].trim()
    // « Designed by X for Hobbii - Copyright © 2018 … », « Design by X - Studio LLC- 2026 » : pied
    // de page, la queue (« for … », tiret, ©, « Copyright ») n'est pas le nom. Forme anglaise
    // « by » seulement (les autres libellés gardent leur comportement).
    if (/^design(?:ed)? by\s/i.test(t)) {
      x = x.replace(/\s+(?:for\s.*|[-–—|]\s.*|©.*|copyright.*)$/i, '').trim()
      // Marque d'éditeur seule (« Hobbii », « Hobbii.com ») : pied de page, pas un auteur.
      if (x.length < 2 || /^hobbii(?:\.\w+)?$/i.test(x)) return null
      // Prose (« Designed by hand, this sweater is knit … ») plutôt qu'un crédit : refusée si le
      // premier mot est en minuscule ou un mot de prose courant (liste fermée en/fr/de/es), ou si
      // la phrase se termine par un point après plus de 6 mots. Sinon on garde le crédit, coupé à
      // la première virgule (« Jean-Pierre Smith, Knitwear Studio » -> « Jean-Pierre Smith »).
      x = x.replace(/\s*,.*$/, '').trim()
      const tokens = x.split(/\s+/)
      const first = tokens[0] || ''
      const nameTokens = tokens.filter((w) => !/^(?:&|and|et|und|y|e|de|la|le|del|van|von|der|den|du|di|da|dos|ten|ter)$/.test(w))
      if (
        !x || /^\p{Ll}/u.test(first) || PROSE_FIRST_WORD_RE.test(first) ||
        nameTokens.length > 8 || (/\.$/.test(x) && tokens.length > 6)
      ) return null
    }
    // Fo2 : « Design: X | Garland, Autumn 2024 » → « | … » est une COLLECTION/saison,
    // pas un co-auteur. Signal SÛR = année 4 chiffres (les saisons Sommer/Winter/Summer
    // sont des patronymes → risque d'amputer un vrai auteur, écartées). On ne retire la
    // partie droite que si elle porte une année ET n'est pas un éditeur « … Design ».
    const pipeIdx = x.indexOf('|')
    if (pipeIdx > -1) {
      const left = x.slice(0, pipeIdx).trim()
      const right = x.slice(pipeIdx + 1).trim()
      if (left.length >= 2 && !/design\s*$/i.test(right) && /\b(?:19|20)\d{2}\b/.test(right)) x = left
    }
    return x
  }
  // #7 : marque en tête « <Marque> Design [: Modell …] » (DROPS/Garnstudio/Hobbii Design…).
  // Ancré début de ligne, marque courte SANS ponctuation, « Design » avec D majuscule
  // (n'attrape pas une phrase « … design … »), suivi de fin de ligne ou d'un « : n° modèle »
  // (jeté). Renvoie « <Marque> Design » pour coller aux références (« auteur: DROPS Design »).
  const brand = /^([A-ZÀ-Ÿ][A-Za-zÀ-ÿ0-9&'’ -]{1,28}?)\s+Design\b(?:\s*:.*)?$/.exec(t)
  if (brand) return brand[1].trim() + ' Design'
  // Pied de page « … Hobbii Design, <Nom> » → « <Nom> | Hobbii Design » (fallback, non ancré).
  const hobbiiComma = HOBBII_COMMA_RE.exec(t)
  if (hobbiiComma) return hobbiiComma[1].trim() + ' | Hobbii Design'
  // Pied de page « … <collection arbitraire>, <Nom> - Copyright … » (3e variante, cf.
  // commentaire de GENERIC_COMMA_COPYRIGHT_RE) : nom seul, sans suffixe de marque fabriqué.
  const genericComma = GENERIC_COMMA_COPYRIGHT_RE.exec(t)
  if (genericComma) return genericComma[1].trim()
  const copyrightBrand = COPYRIGHT_BRAND_RE.exec(t)
  if (copyrightBrand && !isGenericLegalPhrase(copyrightBrand[1].trim())) return copyrightBrand[1].trim()
  // Croissant Sweater (07/12) : pied de page « ©Veronika Lindberg Kutovakika » ou
  // « ©Veronika Lindberg @Kutovakika » (puis « … 01 » en bas des pages suivantes). La ligne ENTIÈRE
  // doit avoir cette forme : © COLLÉ au prénom (« © Coco Amour Knitwear », avec espace, reste sans
  // auteur : test existant), DEUX mots en majuscule initiale (le nom), puis au plus
  // une marque (« @marque » ou mot) et un numéro de page. Ne prend pas « © 2024 Marque » (l'année
  // n'est pas un mot en majuscule), ni « © Hobbii All rights reserved » (mots légaux), ni une phrase.
  const copyrightName = COPYRIGHT_NAME_RE.exec(t)
  if (copyrightName && ![copyrightName[1], copyrightName[2]].some((w) => /^(?:design|designs)$/i.test(w) || isGenericLegalPhrase(w))) {
    return `${copyrightName[1]} ${copyrightName[2]}`
  }
  return null
}

// L'auteur retenu dit-il tout ce que dit sa ligne ? « Design: Ana Lind | Autumn 2024 » non : la
// saison n'est nulle part ailleurs, la ligne part en note.
function authorCoversLine(text, author) {
  const words = (t) => String(t).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []
  const known = new Set(words(author))
  const label = new RegExp('^(?:(?:' + DESIGN_PREFIX_COLON + ')\\s*:|(?:' + DESIGN_PREFIX_BY + ')\\s)', 'i')
  return words(String(text).trim().replace(label, '')).every((w) => known.has(w))
}

// Un titre qui change de fil au milieu du travail (« Passer au fil B », « With red yarn ») ou qui le
// nomme seul (« Fil A », légende de diagramme) est lu comme une rubrique Fil : la consigne partait dans
// la fiche, et les rangs qui la suivent dans une section « Instructions » à part. Elle redevient une
// ligne de la section de travail en cours, suivie de ses rangs. Le vrai bloc Fil n'est pas concerné : il
// donne une quantité, ou vient avant toute section de travail.
const YARN_CHANGE_TITLE_RE = /^(?:(?:avec|with|using|mit|med|met|con|passer|passare|pasar|changer|change|switch|cambiar|cambiare|wechseln|skift|byt|bytt|wissel)\s.*|\p{L}+\s+\p{Lu})$/iu
const YARN_QUANTITY_RE = /\d\s*(?:g|gr|oz|pelotes?|skeins?|balls?)\b/i
function yarnChangesToWork(sections) {
  const out = []
  for (const sec of sections) {
    const prev = out[out.length - 1]
    // Rangs que la segmentation a ouverts dans une section sans titre imprimé, faute de travail en cours.
    if (prev?.yarnChange && !sec.ref && !sec.intro && !sec.titleLine && sec.title === 'Instructions') {
      prev.lines.push(...sec.lines)
      continue
    }
    const inWork = out.some((s) => !s.ref && !s.intro && !s.noise && s.kind !== 'pelote')
    const title = String(sec.title || '').trim()
    if (sec.ref !== 'fil' || !sec.titleLine || !inWork || !YARN_CHANGE_TITLE_RE.test(title) ||
      sec.lines.some((l) => YARN_QUANTITY_RE.test(l.text))) { out.push(sec); continue }
    const lines = sec.lines[0]?.text.trim().replace(/\s*:$/, '') === title ? sec.lines : [{ ...sec.titleLine, text: title }, ...sec.lines]
    if (prev.ref || prev.intro || prev.noise) out.push({ ...sec, ref: null, kind: 'autre', yarnChange: true, lines: lines.slice(1) })
    else { prev.lines.push(...lines); prev.yarnChange = true }
  }
  for (const s of out) if (s.yarnChange && s.kind === 'pelote' && sectionHasRowLine(s)) s.kind = 'autre'
  return out
}

// Le titre d'un bloc de référence ou d'introduction est remplacé par celui de l'app (« Échantillon »,
// « Présentation »). S'il dit autre chose que le nom du bloc (« Échantillon, avec un léger étirement »,
// « TAILLES XS-L », « JOINT INVISIBLE À L'AIGUILLE (JI) »), il reste en première ligne du bloc. Signe
// retenu : une virgule, une parenthèse, un chiffre, une taille, une lettre seule à la fin (« Passer au
// fil B ») ou au moins cinq mots.
const QUALIFIED_TITLE_RE = /[,()\d]|(?<!\p{L})(?:XS|XL|XXL|XXXL)(?!\p{L})|\s(?![SML]$)\p{Lu}$/u
function keepQualifiedTitles(sections) {
  for (const sec of sections) {
    const title = String(sec.title || '').trim()
    if (!(sec.ref || sec.intro) || !sec.titleLine || sec.titleLine.shopHead) continue
    if (['techniques', 'tips'].includes(sec.ref)) continue // ces blocs gardent leur titre
    if (!QUALIFIED_TITLE_RE.test(title) && title.split(/\s+/).length < 5) continue
    if (sec.lines.some((l) => l === sec.titleLine || l.text.includes(title))) continue
    sec.lines.unshift({ ...sec.titleLine, text: title })
  }
}

// Fusionne les sections d'introduction de tête (« info », préambule) en UNE section
// « Présentation » faite de notes : c'est la forme que patternToMd resérialise en
// texte libre d'intro. Une section intro = une note (texte recollé).
const NUM_ROW_LINE_RE = /^\s*\d+\s*(?:[.):]|\s*[-–]\s*\d+)/

// Une note du préambule (ligne d'intro ou extraNotes) → step { t, note }, avec la MÊME
// grammaire de vecteurs multi-tailles que linesToSteps (steps.js) applique à toutes les
// autres sections — modèle direct : parseIntro (pattern-md/parse.js) applique déjà
// applySizeVectors aux lignes du préambule au RE-parse du MD, donc l'omettre ici rend le
// document non stable au premier aller-retour (resérialisé en notation alternée par
// serialize.js dès que le nombre de valeurs colle à `n`, cf. campagne 2026-08-27,
// tidepool-tee-es-25fecf39 et 3 autres témoins). `applySizeVectors` porte déjà la règle de
// non-invention (§4.2) : un vecteur dont le nombre de valeurs ne correspond pas à `n` reste
// verbatim, `c` reste vide — on ne la contourne pas ici.
function noteFromText(text, { bold = false, n = 1 } = {}) {
  const src = String(text ?? '').replace(/\s{2,}/g, ' ').trim()
  if (!src) return null
  const { t, c } = applySizeVectors(src, n)
  const et = bold ? `**${t}**` : t
  return c.length ? { t: et, c, note: true } : { t: et, note: true }
}

function consolidateIntro(work, extraNotes = [], n = 1) {
  // Une section « info » qui contient des rangs numérotés n'est pas une intro :
  // c'est du travail mal titré (cas « PATTERN – … » avalé par l'info).
  for (const s of work) {
    if (s.intro && s.lines.filter((l) => NUM_ROW_LINE_RE.test(l.text)).length >= 2) s.intro = false
  }
  // Les blocs info sont éparpillés sur la page de garde : on les prend PARTOUT,
  // pas seulement en tête (l'ordre Hobbii met matériel/abréviations avant l'info).
  const intro = work.filter((s) => s.intro)
  work = work.filter((s) => !s.intro)
  // Une note par ligne logique (les lignes ont déjà été recollées par reflowLines) :
  // colle au découpage en paragraphes des références.
  const steps = intro
    .flatMap((sec) => sec.lines.map((l) => noteFromText(l.text, { bold: l.bold, n })))
    .filter(Boolean)
  // Retour Alexia (poncho) — lignes non-glossaire rejetées d'une section abbr sur-étendue
  // (extractReference, routage de la section abbr) : la section abbr elle-même est écartée
  // du travail juste au-dessus (filter (s) => !s.ref), donc ces lignes disparaîtraient
  // avec elle sans ce raccord. Elles rejoignent la Présentation (visible AVANT le rang 1,
  // la section est toujours en tête de `work` via l'unshift ci-dessous).
  for (const text of extraNotes) {
    const step = noteFromText(text, { n })
    if (step) steps.push(step)
  }
  if (steps.length) work.unshift({ title: 'Présentation', kind: 'autre', ref: null, presteps: steps, lines: [] })
  return work
}

// Une section titrée restée VIDE ne disparaît pas : son titre est du texte du patron (« Diagramme C »,
// « Bon à savoir », « XS = 41 rangs », « Bakside »). Il devient une remarque `{ t: '**<titre>**', note: true }`
// (même format que les notes de consolidateIntro ci-dessus) en TÊTE des steps de la section SUIVANTE ; à
// défaut de suivante, en FIN des steps de la PRÉCÉDENTE. Restent écartés : le titre d'un bloc boutique ou
// réseaux dont le contenu a été retiré (`shopHead`, boilerplate.js), un titre déjà porté par la fiche
// (`known` : nom du patron, auteur), une suite de glyphes sans mot ni chiffre (« ¶ o o ») et la mention de couverture « Patron de tricot ». `rescued` reçoit ces remarques : elles ne comptent pas dans la confiance.
const SITE_ONLY_RE = /^(?:https?:\/\/)?(?:www\.)?(?:[a-z0-9-]+\.)+(?:com|net|org|eu|fr|de|dk|es|it|nl|no|se|fi|pl|ch|be|at|uk|ca)\/?$/i
function mergeEmptyTitledSections(work, { n, known = [], rescued, dropped, sizeLabels = [] }) {
  const isEmpty = (s) => !(s.presteps?.length || s.lines.length || s.keepTitle)
  const stepsOf = (s) => s.presteps || linesToSteps(s.lines, { kind: s.kind, n })
  const fold = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const knownTexts = new Set(known.map(fold).filter(Boolean))
  const isCoverLabel = (sec, title) => {
    const words = title.split(/\s+/)
    return sec.page === 0 && words.length <= 3 && words.some((w) => GENERIC_COVER_TITLE_RE.test(w))
  }
  const isText = (title) => {
    const chars = title.match(/[\p{L}\p{N}]/gu) || []
    return chars.length === 1 || new Set(chars).size > 1
  }
  // « www.exemple.fr », « Page 2 sur 4 » : un pied de page, pas un titre du patron. Une adresse avec un
  // chemin (vidéo d'une technique) reste.
  const isFooter = (title) => noiseKind(title) || SITE_ONLY_RE.test(title)
  // Un vrai nom de partie (« Pouce ») au-dessus d'un lien vidéo de la boutique reste un titre du patron.
  const isShopHead = (sec, title) => !!sec.titleLine?.shopHead && !kindForTitle(title)
  // Un titre de PARTIE (« BACK YOKE », grande police) suivi sans rien entre les deux d'un sous-titre plus petit de
  // la même page, sans type ni portée de taille (« SECTION 1 ») : la partie est vide, mais c'est elle qui nomme ce
  // qui suit. Elle donne son titre à la section suivante, dont l'ancien titre devient la première remarque.
  const sizeOf = (s) => s.titleLine?.size
  const namesNext = (parent, next) =>
    PIECE_KINDS.has(parent.kind) && parent.page === next.page && !next.ref && !next.noise && !next.titleLine?.openSizes &&
    Number.isFinite(sizeOf(parent)) && Number.isFinite(sizeOf(next)) && sizeOf(next) < sizeOf(parent) - 0.5 &&
    !PIECE_KINDS.has(next.kind) && !kindForTitle(next.title) && resolveSizeScope(next.title, sizeLabels).status === 'none'
  const out = []
  let pendingNotes = []
  let parent = null // { sec, note } : la dernière section vide, si elle peut nommer la suivante
  for (const sec of work) {
    const title = (sec.title || '').trim()
    if (isEmpty(sec)) {
      parent = null
      if (isText(title) && !isFooter(title) && !isShopHead(sec, title) && !knownTexts.has(fold(title)) && !isCoverLabel(sec, title)) {
        const note = { t: `**${title}**`, note: true }
        rescued?.add(note)
        pendingNotes.push(note)
        parent = { sec, note }
      } else if (isFooter(title) || isShopHead(sec, title)) dropped[noiseKind(title) || 'commercial'] += 1
      continue
    }
    if (parent && namesNext(parent.sec, sec)) {
      const own = { t: `**${title}**`, note: true }
      rescued?.add(own)
      pendingNotes = [...pendingNotes.filter((x) => x !== parent.note), own]
      sec.title = parent.sec.title
      sec.kind = parent.sec.kind
      sec.titleLine = parent.sec.titleLine
    }
    parent = null
    if (pendingNotes.length) {
      sec.presteps = [...pendingNotes, ...stepsOf(sec)]
      pendingNotes = []
    }
    out.push(sec)
  }
  if (pendingNotes.length) {
    if (!out.length) return work // cas limite : aucun voisin (résultat à 1 section vide) → inchangé
    const prev = out[out.length - 1]
    prev.presteps = [...stepsOf(prev), ...pendingNotes]
  }
  return out
}

// Numérotation d'occurrence des titres homonymes (un arbitrage tranché le
// 03/09, vague 7) : un PDF peut porter deux sections ou plus avec le MÊME titre
// (« Halsausschnitt » ×2, « Bordure » ×3, « BODY » ×2…) — indiscernables dans le lecteur
// et le sommaire. Si un titre apparaît N ≥ 2 fois, TOUTES ses occurrences reçoivent
// « (1) » … « (N) », dans l'ordre d'apparition du document. Comparaison STRICTEMENT
// égale après trim (ni case-fold ni normalisation unicode : « Corps » vs « CORPS »
// restent distincts). Pas d'heuristique contextuelle (côté gauche/droite) : trop fragile.
//
// LIBELLÉ ≠ CLÉ : le suffixe ne touche QUE le titre affiché — jamais `kind`, ni une clé
// de données. Appelée en FIN de buildReaderFromPages, APRÈS normalizeReaderForSave : les
// ids (slug du titre) et kinds sont déjà posés sur les titres BRUTS et restent intacts ;
// seuls `title` (affiché par le lecteur/le sommaire et émis tel quel par patternToMd)
// change. La section « Présentation » (intro) est exclue : le sérialiseur la reconnaît au
// titre EXACT (« isIntro », serialize.js) pour l'émettre en texte libre d'intro — la
// numéroter casserait cette reconnaissance (et sa traduction, sectionTitleLabel).
export function numberDuplicateSectionTitles(sections) {
  const list = Array.isArray(sections) ? sections : []
  const isIntro = (s) =>
    s.title === 'Présentation' && (s.steps || []).length > 0 && (s.steps || []).every((st) => st.note)
  const work = list.length && isIntro(list[0]) ? list.slice(1) : list
  // Comptage sur les titres trimés (défensif : normalizeReaderForSave trim déjà), ordre
  // d'apparition ; ne compte pas les titres vides (un suffixe sur un titre vide ne
  // distinguerait rien : « (1) » n'est pas un titre).
  const counts = new Map()
  for (const s of work) {
    const t = String(s.title ?? '').trim()
    if (t) counts.set(t, (counts.get(t) || 0) + 1)
  }
  const seen = new Map()
  for (const s of work) {
    const t = String(s.title ?? '').trim()
    if (!t || counts.get(t) < 2) continue
    const k = (seen.get(t) || 0) + 1
    seen.set(t, k)
    s.title = `${t} (${k})`
  }
  return list
}

const isNumberedLabels = (labels) => labels.length > 1 && labels.every((l, i) => l === String(i + 1))

// Le tableau de mesures (size-grid.js) qui porte les tailles du patron, undefined si aucun.
// 1. Mêmes libellés que ceux détectés, ou même compte que le repli T1..Tn.
// 2. À défaut, un tableau plus large qui les contient : en-tête coupé en deux, « XS S M » lu sur
//    « XS … XL ». Seulement si le corps ne chiffre pas le compte détecté (`hasVectors`) : avec
//    « 26 (28) 32 (36) », quatre tailles sont établies, un tableau standard de cinq ne les change pas.
// 3. Aucune taille détectée : des lettres (S, M, L) suffisent, mais « 1 2 3 » peut numéroter des bandes ou
//    des carrés ; il faut un mot de taille ou une légende (`named`), ou un vecteur du même compte.
function pickSizeGrid(tables, { labels, from }, hasVectors) {
  if (from === 'none') return tables.find((t) => !isNumberedLabels(t.labels) || t.named || hasVectors(t.labels.length))
  if (from === 'modal') return tables.find((t) => t.labels.length === labels.length)
  const wanted = labels.map((l) => String(l).toUpperCase())
  const holds = (t) => wanted.every((l) => t.labels.some((g) => g.toUpperCase() === l))
  const exact = tables.find((t) => t.labels.length === wanted.length && holds(t))
  return exact || (hasVectors(wanted.length) ? undefined : tables.find(holds))
}

// `symbolZones` : zones de police de symboles [{ page (1..n), x0, y0, x1, y1 }] (points PDF, y vers
// le haut), une par page au plus. Chacune devient une section de diagramme (symbol-zone-sections.js),
// rendue dans `symbolZoneSections` [{ page (1..n), id, titles }] pour y ranger l'image de la zone.
// `hiddenTextItems` : textes jamais peints écartés à l'extraction (hidden-text.js), rendu dans stats.
export function buildReaderFromPages(pages, { fileName = '', onMerge = null, docMetaTitle = '', symbolZones = [], hiddenTextItems = 0 } = {}) {
  pages = attachRowCounts(joinSplitChartTitles(pages), { mark: true })
  // Auteur (avant nettoyage) : certains pieds de page portent le nom de la designer
  // sur une ligne qui est ELLE-MÊME du bruit d'édition légitime (mention copyright,
  // répétée sur toutes les pages) — bug PDF réel « Metorit - Asymmetrical Shawl »
  // (es) : « Metorit - Hobbii Design, Sys Fredens - Copyright © 2020   Página 1 »
  // est retirée ENTIÈREMENT par stripBoilerplate() (règle copyright générique +
  // ligne structurelle répétée) avant que la détection ci-dessous (sur cleanPages)
  // ne puisse jamais la voir. On cherche donc l'auteur AUSSI sur les pages BRUTES,
  // en lecture seule (on ne retire rien ici, on ne fait que renseigner `author` par
  // avance) : si la ligne est du vrai bruit, stripBoilerplate() la retire de toute
  // façon plus bas (elle ne doit PAS survivre dans le corps, ce n'est pas du contenu
  // de patron) ; si elle survit au nettoyage — cas déjà géré — la boucle existante
  // sur cleanPages ci-dessous la consomme explicitement comme avant ce correctif.
  let author = ''
  for (const l of (pages || []).slice(0, 2).flat()) {
    const a = parseAuthorLine(l.text)
    if (a) { author = a; break }
  }
  // Libellé seul + nom sur la ligne suivante (« Designer: » / « Ana Lind »),
  // lu sur les 3 premières pages (page des crédits, après la couverture et le sommaire).
  if (!author) {
    for (const page of (pages || []).slice(0, 3)) {
      for (let i = 0; i < page.length - 1 && !author; i += 1) author = parseAuthorLabelPair(page[i].text, page[i + 1].text) || ''
      if (author) break
    }
  }

  // Ligne réduite à un « & » seul (liaison entre deux pictogrammes d'un tableau de légende, dont le
  // texte reste en plus de l'image rendue) : sans sens dans un patron, retirée. Seule la ligne
  // ENTIÈRE est visée : « k2tog & p1 » garde son « & ». Posée ici, avant la segmentation, pour ne
  // pas créer d'étape vide. Le moteur ne sait pas retirer le texte sous une région vectorielle
  // (fixé avant extractVectorRegions) : c'est un correctif ciblé, pas cette retenue générale.
  // Tableaux de mesures coupés par la lecture en colonnes, lus par géométrie sur les pages BRUTES : leurs
  // valeurs courtes (« 64 cm », « 66 cm ») passeraient sinon pour des légendes de photo répétées
  // (cas réel). Leurs lignes sont donc gardées par stripBoilerplate, puis retirées plus bas si le
  // tableau est repris dans les Tailles.
  const sizeGrids = readSizeGrids(pages)
  // Titre du document calculé AVANT la segmentation (detectTitle est pure sur les pages
  // brutes, jamais mutées) : segmentSections en a besoin pour épargner de la rétrogradation
  // les mini-sections dont le titre est un fragment du titre (cas réel R0398, cf. segment.js),
  // stripBoilerplate pour retirer les têtes de page qui le répètent, et il est réutilisé plus bas pour
  // pattern.name et la dédup des sections de couverture.
  const docTitle = detectTitle(pages, { metaTitle: docMetaTitle })
  const stripTrace = {}
  let cleanPages = stripBoilerplate(pages, { keep: sizeGrids.lines, trace: stripTrace, docTitle }).map((page) => page.filter((l) => !/^\s*&\s*$/.test(l.text)))
  // Auteur donné par un libellé seul + nom sur la ligne suivante : les DEUX lignes sont retirées
  // des pages AVANT la segmentation (sinon le libellé ouvre une fausse section « Editor and
  // designer ») et deviennent une note. Seule la première paire qui a donné l'auteur est concernée.
  const preNotes = []
  if (author) {
    let removed = false
    cleanPages = cleanPages.map((page, p) => {
      if (removed || p > 2) return page
      const i = page.findIndex((l, k) => k < page.length - 1 && parseAuthorLabelPair(l.text, page[k + 1].text) === author)
      if (i < 0) return page
      removed = true
      preNotes.push(`${page[i].text.trim()} ${page[i + 1].text.trim()}`)
      return page.filter((_, k) => k !== i && k !== i + 1)
    })
  }
  // Les tailles du patron sont connues AVANT la segmentation : un titre « Sizes XL, 2XL… »
  // qui n'en cite qu'une partie ouvre des instructions (cf. isPartialSizeTitle).
  // Détection faite UNE seule fois, ici, et réutilisée plus bas (pour le reader).
  const sizeInfo = detectSizeLabels(cleanPages)
  // Les lignes d'un tableau de mesures repris quittent les pages, ses rangées rejoignent le tableau des
  // tailles (preSizeTable). Avant la copie des lignes juste dessous : elles sont reconnues par identité.
  const hasVectors = (n) =>
    cleanPages.flat().some((l) => !sizeGrids.lines.has(l) && findSizeVectors(l.text).some((v) => v.values.length === n))
  // Un seul jeu de tailles par patron : le tableau choisi le fixe, un tableau d'autres tailles
  // (bonnet en 3 tailles après un pull en 5) reste en texte, sinon ses valeurs changeraient de taille.
  const sizeGrid = pickSizeGrid(sizeGrids.tables, sizeInfo, hasVectors)
  const usableGrids = sizeGrids.tables.filter((t) => sizeGrid && t.labels.join('|') === sizeGrid.labels.join('|'))
  const preSizeTable = usableGrids.flatMap((t) => t.rows)
  if (sizeGrid) sizeInfo.labels = sizeGrid.labels
  const usedLines = new Set(usableGrids.flatMap((t) => [...t.lines]))
  // « SIZE 1-7 » sur la COUVERTURE : gardé en note, il n'ouvre pas de section. Ailleurs, la même ligne est
  // un titre qui referme une partie réservée à une taille (« Size 4 only »… puis « Sizes 1-4 ») : elle
  // reste. Couverture = première page, avant le premier rang et le premier titre par taille.
  const coverEnd = (cleanPages[0] || []).findIndex((l) =>
    ROW_START_RE.test(l.text) || resolveSizeScope(l.text, sizeInfo.labels).status === 'scoped')
  const namesSizes = (l, i, p) =>
    p === 0 && (coverEnd < 0 || i < coverEnd) &&
    isNumberedLabels(sizeInfo.labels) && isNumberRangeLine(l.text, sizeInfo.labels.length)
  preNotes.push(...(cleanPages[0] || []).filter((l, i) => !usedLines.has(l) && namesSizes(l, i, 0)).map((l) => l.text.trim()))
  cleanPages = cleanPages.map((page, p) => page.filter((l, i) => !usedLines.has(l) && !namesSizes(l, i, p)))
  // Zones de police de symboles (Creamohne p5 à p7) : index de page 0..n-1. Les lignes de ces
  // pages sont COPIÉES avec leur page (`zonePage`) : la copie survit à la segmentation et au
  // reflow, et les pages d'entrée ne sont pas modifiées (l'appelant les relit pour les images).
  const zones = (Array.isArray(symbolZones) ? symbolZones : [])
    // Page 1 exclue : la couverture la montre déjà, son image n'est pas rangée (placesZoneImage).
    .filter((z) => z && Number.isInteger(z.page) && z.page >= 2 && z.page <= cleanPages.length)
    .map((z) => ({ ...z, page: z.page - 1 }))
  if (zones.length) {
    const zonePages = new Set(zones.map((z) => z.page))
    cleanPages = cleanPages.map((page, p) => (zonePages.has(p) ? page.map((l) => ({ ...l, zonePage: p })) : page))
  }
  // Pages « Size 3 – back panel » : une section de diagramme par titre (chart-headings.js).
  const bodySize = modalBodySize(cleanPages.flat())
  const chartPages = takeChartPages(cleanPages, sizeInfo.labels, {
    zonePages: new Set(zones.map((z) => z.page)),
    isRow: (text) => ROW_START_RE.test(text),
    isTitle: (line) => isTitleLine(line, bodySize),
    isForAll: (text) => findSizeVectors(text).some((v) => v.values.length === sizeInfo.labels.length),
    rawPages: pages,
  })
  cleanPages = chartPages.pages
  const isGerman = detectGerman(cleanPages)
  let sections = insertChartPages(groupSymbolZoneSections(
    segmentSections(cleanPages, { isGerman, onMerge, sizeLabels: sizeInfo.labels, docTitle }),
    zones,
    { sizeLabels: sizeInfo.labels },
  ), chartPages.blocks)

  // Auteur : ligne « X | Hobbii Design » ou « Design : X » sur les 2 premières pages.
  // Détecté et retiré ICI, AVANT reflowLines juste en dessous : reflowLines COPIE
  // chaque objet ligne non fusionné (`{ ...l }`, cf. reflow.js) — passé ce point,
  // `sec.lines` ne pointe plus vers les mêmes objets que `cleanPages`, et un flag
  // `consumed` posé sur l'original (comme ci-dessous) deviendrait invisible à un
  // filtre appliqué après coup (bug section fantôme : la ligne auteur, déjà captée
  // dans pattern.author, survivait dupliquée dans le corps — vérifié sur deux PDF
  // réels, Martha - Blouse with lace pattern (de) et Spring Flora - Neck Warmer
  // (en)). Cette détection lit déjà les lignes BRUTES de cleanPages (jamais
  // reflowées, cleanPages n'est lui-même jamais réaffecté) : la faire ici, avant
  // reflow, ne change rien à ce qu'elle reconnaît (aucun risque pour un auteur
  // scindé sur 2 lignes physiques que seul le reflow aurait recollé — ce cas n'a
  // jamais été géré, ni avant ni après ce correctif), seulement à la fiabilité du
  // retrait de la ligne consommée. Filet de sécurité : ne fait que RE-confirmer
  // (ou consommer explicitement la ligne du corps) — `author` peut déjà être
  // renseigné par la détection sur pages brutes ci-dessus.
  for (const l of (cleanPages || []).slice(0, 2).flat()) {
    if (l.consumed) continue
    const a = parseAuthorLine(l.text)
    // Auteur déjà trouvé sur les pages brutes (ligne retirée depuis par stripBoilerplate) :
    // une AUTRE ligne « Conception : … » plus loin n'est pas l'auteur (souvent une consigne),
    // elle ne l'écrase pas et reste dans le corps.
    if (a && (!author || a === author)) {
      author = a
      l.consumed = true
      if (!authorCoversLine(l.text, author)) preNotes.push(l.text.trim())
      break
    }
  }
  // Glossaire mis en page en deux colonnes SANS séparateur (Hobbii/Go handmade) : lu ICI,
  // avant le reflow de la l.226 — celui-ci agglutine les entrées courtes en un seul
  // paragraphe et détruit la structure clé/définition. Portée stricte :
  // les seules sections déjà reconnues comme rubrique d'abréviations.
  const preAbbr = []
  for (const sec of sections) {
    if (sec.ref !== 'abbr') continue
    const g = readColumnGlossary(sec.lines)
    if (!g) continue
    // Garde anti-faux-positif (régression réelle détectée sur Mia_Cardigan, patron de
    // référence pour ce cas) : readColumnGlossary vise EXPLICITEMENT les glossaires
    // SANS séparateur (cf. son en-tête), mais ne vérifie pas cette prémisse — sur un
    // vrai glossaire « clé = déf » (Mia : 15 lignes « BOR = beginning of round », etc.),
    // les abscisses du signe « = » s'alignent PAR HASARD sur ≥3 lignes de longueur de
    // clé voisine (st(s)/wyif/M1L) et font voter une fausse colonne : le module renvoie
    // alors un « glossaire » tronqué à 4 entrées, les 11 autres fuyant en notes
    // agglutinées (vérifié bout en bout : 15 entrées propres → 4 + prose parasite en
    // intro). Le mécanisme séparateur existant — `execAbbrLine`, reference.js, DÉJÀ
    // exporté et réutilisé ici tel quel (pas de regex locale réinventée : une première
    // version utilisait une regex maison `[=:]` qui ratait le dialecte tiret « - »/« – »
    // documenté ailleurs dans reference.js — revue de code) — gère déjà ce cas
    // correctement AVANT ce lot ; on ne le supplante que si la lecture en colonnes a
    // strictement PLUS à offrir que ce que ce mécanisme voit déjà tout seul — jamais si
    // elle en voit AUTANT ou MOINS (cas Mia : 15 ≥ 4 → on s'efface). Bonus d'`execAbbrLine`
    // (vs une regex maison) : il applique déjà `rejectAsAbbr`/`isNonGlossaryDef`, donc il
    // ne compte pas la prose à deux-points (« NOTE : … ») comme une fausse ligne séparateur.
    // Défaut restant, hors périmètre ici (limité à assemble.js/reference.js) :
    // readColumnGlossary lui-même n'a pas cette garde et la referait pour
    // tout futur appelant — à durcir dans glossary-columns.js plus tard.
    const sepLines = sec.lines.filter((l) => execAbbrLine(l.text)).length
    if (sepLines >= g.entries.length) continue
    preAbbr.push(...g.entries)
    preNotes.push(...g.notes)
    for (const l of g.consumed) l.consumed = true
  }
  for (const sec of sections) sec.lines = sec.lines.filter((l) => !l.consumed)
  sections = yarnChangesToWork(sections)
  keepQualifiedTitles(sections)
  // Blocs de contact (« Service client ») écartés plus bas : titre et lignes comptés dans la trace.
  const { noiseLinesDropped } = stripTrace
  for (const sec of sections) if (sec.noise) noiseLinesDropped.contact += sec.lines.length + (sec.titleLine ? 1 : 0)

  for (const sec of sections) sec.lines = reflowLines(sec.lines, { para: sec.intro, isGerman })
  // Consommée ICI, APRÈS reflow et AVANT extractReference() (cf. ease.js pour le détail) :
  // reflowLines vient de tourner (l.311), donc `sections` porte déjà les objets ligne
  // COPIÉS (`{ ...l }`, cf. reflow.js) — ce sont ces MÊMES objets qu'extractReference()
  // recevra juste en dessous. Marquer `consumed` ici, plutôt qu'après coup, évite
  // exactement le piège de copie documenté plus haut (bug « section fantôme » de la
  // ligne auteur, l.253) : marquer un objet PRÉ-reflow serait invisible après le reflow
  // suivant. Nécessaire depuis que detectEaseHint balaie aussi les blocs référence hors
  // 'mesures' (ex. 'echantillon') : ceux-ci NE sont PAS retirés du corps comme 'mesures'
  // l'est — extractReference() (reference.js:1261) déverse verbatim toute ligne non
  // consommée d'une section ref==='echantillon' dans reference.gauge, rendu ensuite en
  // bloc « ## Échantillon {gauge} » (refblocks.js) — sans ce consumed, la phrase promue
  // en ease: y ressurgirait dupliquée. consumeEaseHintLine() ne marque QUE la ligne
  // effectivement promue (même objet que detectEaseHint aurait trouvé) et ne touche
  // rien si aucune phrase n'est trouvée.
  const easeHint = consumeEaseHintLine(sections)
  const sizeLabels = sizeInfo.labels.length ? sizeInfo.labels : ['Taille unique']
  const n = sizeLabels.length

  const { reference, sizeSub, notes } = extractReference(sections, { n, sizeLabels, preAbbr, preNotes, preSizeTable })

  // Filtre séparé (nécessaire même après celui du bloc auteur ci-dessus) : extractReference
  // consomme ses propres lignes (abréviations, étiquettes, glanage aiguilles/fil/échantillon,
  // cf. reference.js) en posant `consumed` sur les copies reflowées qu'il reçoit — un filtre
  // AVANT reflow ne les verrait pas.
  for (const sec of sections) sec.lines = sec.lines.filter((l) => !l.consumed)

  // Bloc de RÉFÉRENCE qui contient de vrais rangs (Croissant Sweater, 09/12/2026) : un bloc
  // Aiguilles/Échantillon/Fil/Matériel/Tailles reste référence (ref posé, rien ne le
  // reclasse), ses lignes non consommées sont déversées telles quelles dans la fiche
  // Matériel, donc non cochables, et l'import se déclare quand même « confiance haute ».
  // On le DIT : un avertissement par rubrique + plafond de confiance (computeConfidence).
  // Signal : ROW_START_RE (mot de rang + numéro, « Rnd 1: … »), le même que celui qui
  // reclasse déjà une section Tailles en travail. Ne doit PAS attraper : un bloc de mesures
  // sans rang, un glossaire d'abréviations (« Rnd = round », pas de numéro) ni la rubrique
  // Techniques, dont les tutoriels portent légitimement des « Row 1 (RS) : … ».
  const workInRefCounts = new Map()
  for (const sec of sections) {
    const blockKey = WORK_REF_BLOCK_KEYS[sec.ref]
    if (!blockKey || sec.noise) continue
    const count = sec.lines.filter((l) => ROW_START_RE.test(String(l.text || ''))).length
    if (count) workInRefCounts.set(blockKey, (workInRefCounts.get(blockKey) || 0) + count)
  }

  // Titre de couverture = titre du document (bug Jumper49) : le titre est détecté
  // comme un titre de SECTION (page de garde) et l'intro/description atterrit dans
  // cette section au lieu d'être reconnue comme « info » → elle serait sérialisée
  // en section de travail au lieu de rejoindre la Présentation. On marque en intro
  // toute section de la page 0 dont le titre redouble le titre du document : le
  // garde-fou de consolidateIntro (≥2 rangs numérotés) évite d'avaler une vraie
  // section de travail qui porterait, par coïncidence, le même titre.
  //
  // Titre interlettré (cf. spaced-title.js) : segmentSections() détecte les titres de
  // section par taille/police (isTitleLine), INDÉPENDAMMENT de detectTitle() — la section
  // fantôme garde donc son titre RAW « M I A C A R D I G A N », jamais recollé, alors que
  // detectTitle() rend désormais « Mia Cardigan » (restauré via la fiche d'identité). Une
  // comparaison littérale ne matche plus jamais (bug réel, mesuré sur Mia Cardigan : la
  // section fantôme et sa ligne de copyright survivaient malgré le titre déjà corrigé).
  // On normalise donc les deux côtés par le même recollage avant de comparer.
  // Mêmes sources de recollage que detectTitle (fiche d'identité, lignes des deux premières pages).
  const titleTexts = pages.slice(0, 2).flat().map((l) => l.text)
  const normalizeTitleForDedup = (t) => {
    const raw = String(t || '').trim()
    if (!raw) return ''
    return restoreSpacedTitle(raw, { metaTitle: docMetaTitle, texts: titleTexts }).toLowerCase()
  }
  // docTitle est calculé en amont (avant segmentSections, cf. plus haut) : detectTitle()
  // est pure sur `pages` (jamais muté), réutilisé ici pour la dédup et plus bas pour
  // pattern.name.
  const docTitleNorm = normalizeTitleForDedup(docTitle)
  if (docTitleNorm) {
    for (const sec of sections) {
      if (!sec.ref && !sec.noise && sec.page === 0 && !sec.intro &&
          normalizeTitleForDedup(sec.title) === docTitleNorm) {
        sec.intro = true
      }
    }
  }

  // Section de couverture au libellé générique (« Patron », « Anleitung »…) : le bandeau
  // de gabarit reprend le mot générique comme titre de SECTION (isTitleLine, indépendant
  // de detectTitle ci-dessus) et son corps répète tout ou partie du VRAI titre du document
  // déjà extrait, PDF réel : « Classic Sweater » (ligne 1) suivie de « Soft Bamboo
  // "double" » (ligne 2, sous-titre glosé PAR detectTitle dans docTitle — jamais présent
  // seul, ligne à ligne, dans le corps de la section). Le discriminant est « la ligne
  // correspond, mot entier, à un fragment du titre du document » (comparaison sur des mots
  // complets, jamais une coupure en milieu de mot — « Sweater » seul ne qualifie pas).
  // Seules CES lignes-là sont retirées : le reste du corps (description du produit,
  // composition, longueur au mètre…) n'est pas du bruit de mise en page et rejoindrait
  // l'introduction avec la section (sec.intro, cf. consolidateIntro) au lieu de disparaître
  // avec les lignes de titre. Si plus aucune ligne ne reste après ce retrait, la section
  // part en bruit comme avant. Portée volontairement étroite pour ne jamais perdre de
  // contenu : page 0 seulement, ligne courte (≥ 4 caractères, écarte un mot-outil isolé
  // qui coïnciderait avec le titre par hasard), et jamais si la section porte le moindre
  // rang détectable (sectionHasRowLine, même garde que la reclassification pelote→autre
  // plus haut) : un vrai patron ne serait jamais évacué par coïncidence de titre.
  const lineIsTitleLead = (lineNorm) =>
    lineNorm.length >= 4 && (' ' + docTitleNorm + ' ').includes(' ' + lineNorm + ' ')
  if (docTitleNorm) {
    for (const sec of sections) {
      if (!sec.ref && !sec.noise && !sec.intro && sec.page === 0 &&
          GENERIC_COVER_TITLE_RE.test(sec.title.trim()) &&
          !sectionHasRowLine(sec) &&
          sec.lines.some((l) => lineIsTitleLead(normalizeTitleForDedup(l.text)))) {
        const kept = sec.lines.filter((l) => !lineIsTitleLead(normalizeTitleForDedup(l.text)))
        if (kept.length) {
          sec.lines = kept
          sec.intro = true
        } else {
          sec.noise = true
        }
      }
    }
  }

  // Fragments du titre de couverture promus en sections (cas réel R0398,
  // socks-with-diamond-pattern-fr) : « Chaussettes », « à motifs de losanges »,
  // « motifs de losanges » sont des MORCEAUX du titre du document (detectTitle recolle
  // « Chaussettes » + « à motifs de losanges » en « Chaussettes à motifs de losanges »),
  // promus par la seule grande police de couverture (35 pt). Une section de page 0/1 dont
  // le titre est un fragment mot-à-mot du titre du document, sans ref et sans rang
  // détectable, n'est pas une rubrique : ses lignes qui sont elles-mêmes des fragments de
  // titre sont retirées, le reste (phrase d'intro réelle, ligne « Design : … ») est
  // PRESERVÉ en rejoignant la Présentation (sec.intro, fusionné par consolidateIntro) ;
  // si plus rien ne reste, la section part en bruit. Bornes : fragment d'AU MOINS 2 mots
  // (un titre d'un seul mot comme « Motifs » peut être une vraie rubrique de travail) ou
  // section vide ; même discriminant mot-entier que lineIsTitleLead ci-dessus.
  if (docTitleNorm) {
    for (const sec of sections) {
      if (sec.ref || sec.noise || sec.intro || sec.page > 1 || sectionHasRowLine(sec)) continue
      const titleNorm = normalizeTitleForDedup(sec.title)
      if (!titleNorm || titleNorm === docTitleNorm || !lineIsTitleLead(titleNorm)) continue
      if (!/\s/.test(titleNorm) && sec.lines.length > 0) continue
      const kept = sec.lines.filter((l) => !lineIsTitleLead(normalizeTitleForDedup(l.text)))
      if (kept.length) {
        sec.lines = kept
        sec.intro = true
      } else {
        sec.noise = true
      }
    }
  }

  // Nettoyage des sections « diagramme » (axes puis légende collée) AVANT consolidateIntro et
  // mergeEmptyTitledSections : ces deux passes lisent sec.lines (stepsOf, vides). Cas réel : un
  // « CHART A LEFT » vide devant un « CHART A RIGHT » qui porte une ligne d'axe et une légende
  // collée doit voir ses lignes nettoyées, pas brutes.
  const abbrKeys = Object.keys(reference.abbr || {})
  for (const sec of sections) {
    if (sec.ref || sec.noise || sec.kind !== 'diagramme') continue
    const hadLines = sec.lines.length > 0
    sec.lines = sec.lines.filter((l) => !isAxisNumberLine(l.text)).flatMap((l) => {
      // Numéro de rang de l'axe collé devant la première entrée de la légende (Croissant, CHART A
      // XS-L partie 1 : « 51 RS: Knit. WS: Purl. ») : le « 51 » est l'étiquette d'un rang du
      // schéma, posée à la même hauteur que la légende. Retiré seulement devant « RS: » / « WS: ».
      const text = l.text.replace(/^\d{1,3}\s+(?=[RW]S:)/, '')
      const pieces = splitGluedLegend(text, abbrKeys)
      return pieces.length > 1 ? pieces.map((piece) => ({ ...l, text: piece })) : [{ ...l, text }]
    })
    // Jamais perdre un titre de diagramme (Knits-to-Wear « CHART A3 PART 1 » : un seul numéro
    // d'axe sous le titre) : une section vidée PAR le nettoyage reste, sans étape, comme avant.
    if (hadLines && !sec.lines.length) sec.keepTitle = true
    // Diagramme par taille sans légende : la section attend son image (index.js). Tailles illisibles :
    // elle reste aussi, avec l'avertissement de portée.
    if (sec.titleLine?.openSizes || ['scoped', 'unresolved'].includes(resolveChartScope(sec.title, sizeLabels).status)) sec.keepTitle = true
  }

  const workAll = consolidateIntro(sections.filter((s) => !s.ref && !s.noise), notes, n)
  const rescuedTitles = new WeakSet()
  const merged = mergeEmptyTitledSections(workAll, { n, known: [docTitle, author], rescued: rescuedTitles, dropped: noiseLinesDropped, sizeLabels }).filter(
    (s) => s.presteps?.length || s.lines.length || s.keepTitle,
  )
  // Étiquettes de portée (« Only sizes S and L: », « All sizes: », « SECTION 3: ») : la suite de la partie qui précède,
  // pas des sections (scope-attach.js).
  const { sections: work, warnings: attachWarnings } = attachScopeSections(merged, {
    sizeLabels,
    stepsOf: (s) => s.presteps || linesToSteps(s.lines, { kind: s.kind, n }),
    rescued: rescuedTitles,
    bodySize,
  })

  const stats = { sectionsTotal: 0, sectionsKnown: 0, totalLines: 0, structuredLines: 0, vectorsSeen: 0, vectorsOk: 0, bySection: {} }
  // Portée par taille (spec 2026-12-18), lue dans le titre BRUT (avant numérotation « (n) »).
  const SCOPE_CODES = { unresolved: WARNING_CODES.IMPORT_SCOPE_UNRESOLVED, overflow: WARNING_CODES.IMPORT_SCOPE_OVERFLOW, check: WARNING_CODES.IMPORT_SCOPE_CHECK }
  // Étiquettes rattachées à leur partie dont la portée n'a pas pu être lue : le titre reste en remarque, on le dit.
  const scopeWarnings = attachWarnings.map((w) => W(WARNING_CODES.IMPORT_SCOPE_UNRESOLVED, { section: w.section }))
  const stepsBySection = work.map((sec) => sec.presteps || linesToSteps(sec.lines, { kind: sec.kind, n }))
  // Dernier bloc d'une suite par taille (Croissant « Size 5XL ») : rien ne le ferme, il avale le
  // bloc commun qui suit. Ce bloc commence au premier nombre donné à une autre taille ; il repasse
  // en tête de la partie suivante, commune. Sans bloc par taille avant, on ne déplace rien.
  const scopedTitle = (sec) => resolveSizeScope(sec?.title, sizeLabels)
  work.forEach((sec, i) => {
    const own = scopedTitle(sec)
    const next = work[i + 1]
    if (own.status !== 'scoped' || own.sizes.length * 2 > sizeLabels.length) return
    if (scopedTitle(work[i - 1]).status !== 'scoped' || !next || scopedTitle(next).status !== 'none') return
    const cut = spillIndex(stepsBySection[i], own.sizes, sizeLabels)
    // Le bloc commun s'ouvre sur des nombres propres à CHAQUE taille. Un « encore 10 fois » (CECILE,
    // même nombre pour toutes) n'en est pas un : on garderait alors des rangs du bloc dans la suite.
    const perSize = (v) => v.length === sizeLabels.length && v.every((x) => /\d/.test(x)) && new Set(v).size > 1
    if (cut > 0 && (stepsBySection[i][cut].c || []).some(perSize)) {
      stepsBySection[i + 1] = [...stepsBySection[i].splice(cut), ...stepsBySection[i + 1]]
    }
  })
  const readerSections = work.map((sec, i) => {
    const steps = stepsBySection[i]
    const structuredForConfidence = steps.filter(STRUCTURED_FOR_CONFIDENCE).length
    stats.sectionsTotal += 1
    if (kindForTitle(sec.title)) stats.sectionsKnown += 1
    stats.totalLines += steps.filter((st) => !rescuedTitles.has(st)).length
    stats.structuredLines += structuredForConfidence
    for (const line of sec.lines) {
      for (const v of findSizeVectors(line.text)) {
        stats.vectorsSeen += 1
        if (v.values.length === n) stats.vectorsOk += 1
      }
    }
    // `openSizes` : liste de tailles coupée, incomplète (chart-headings.js).
    const scope = sec.titleLine?.openSizes ? { warning: 'unresolved' } : sectionScope(sec.title, steps, sizeLabels, sec.kind)
    if (scope.warning) {
      scopeWarnings.push(W(SCOPE_CODES[scope.warning], { section: sec.title, sizes: resolveSizeScope(sec.title, sizeLabels).sizes?.join(', ') }))
    }
    return { id: '', kind: sec.kind, title: sec.title, steps, ...(scope.sizes ? { sizes: scope.sizes } : {}) }
  })

  // Normalisation identique à la sauvegarde de l'éditeur : ids, compaction {{i}}, longueurs n.
  const reader = normalizeReaderForSave(
    stripCountMarks({
      sizeLabels,
      sizeSub: sizeSub && sizeSub.values.length === n ? sizeSub.values : [],
      sizeSubLabel: sizeSub && sizeSub.values.length === n ? sizeSub.label : '',
      easeHint,
      sections: readerSections,
      reference,
    }),
    sizeLabels,
  )
  const warnings = validateReader(reader)
  readerSections.forEach((s, i) => {
    const steps = reader.sections[i]?.steps || []
    const structuredForConfidence = steps.filter(STRUCTURED_FOR_CONFIDENCE).length
    const counted = steps.length - s.steps.filter((st) => rescuedTitles.has(st)).length
    stats.bySection[reader.sections[i]?.id || `sec${i}`] = counted ? Math.round((structuredForConfidence / counted) * 100) : 0
  })
  // L'avertissement est poussé AVANT le calcul : il compte dans `validScore` (le score global
  // baisse), et `workInReference` plafonne en plus le niveau à « medium ».
  for (const [blockKey, count] of workInRefCounts) {
    warnings.push(W(WARNING_CODES.IMPORT_WORK_IN_REFERENCE, { blockKey, count }))
  }
  const confidence = computeConfidence({ stats, warnings, workInReference: workInRefCounts.size > 0 })
  // APRÈS le calcul : ne rien réserver est la prudence voulue, pas un défaut de lecture.
  warnings.push(...scopeWarnings)
  // Rangs restés dans une entrée du chapitre Techniques (chapters.js) : souvent légitimes (un point
  // expliqué en deux rangs), donc sans effet sur la confiance, mais pas cochables : on le dit.
  for (const sec of sections) {
    if (!sec.chapterEntry || sec.ref !== 'techniques') continue
    // Un vrai montage (dix mailles ou plus) compte aussi : « Front neck decreases » suivi de « Cast on
    // 120 stitches » est une partie du patron prise pour une technique.
    const count = sec.lines.filter((l) => ROW_START_RE.test(String(l.text || '')) || castOnCount(l.text) >= 10).length
    if (count) warnings.push(W(WARNING_CODES.IMPORT_ROWS_IN_TECHNIQUE, { section: sec.title, count }))
  }
  // Tableau de mesures reconnu mais pas sûr (unités mélangées, valeur manquante, tailles qui ne sont pas
  // celles du patron) : son texte est resté tel quel, on le dit. Après le calcul, comme ci-dessus.
  const refusedPages = sizeGrids.tables.filter((t) => !usableGrids.includes(t)).map((t) => t.page + 1)
  for (const page of [...new Set([...sizeGrids.unreadPages, ...refusedPages])].sort((a, b) => a - b)) warnings.push(W(WARNING_CODES.IMPORT_SIZE_TABLE_UNREAD, { page }))
  stats.multiColPages = countMultiColPages(pages)
  stats.hiddenTextItems = hiddenTextItems
  // Trace d'un sommaire écarté : combien de lignes sont parties (0 = aucun sommaire).
  stats.tocLinesDropped = stripTrace.tocLinesDropped
  // Étiquettes de schéma écartées (figure-labels.js) : jamais perdues sans trace.
  stats.figureLabelsDropped = stripTrace.figureLabelsDropped
  stats.noiseLinesDropped = noiseLinesDropped
  const blocking = computeBlocking(pages)

  const base = cleanFileNameTitle(fileName)
  const pattern = {
    name: docTitle || base,
    type: 'knitting',
    category: '',
    categoryCustom: '',
    author,
    sizes: isSingleSize(sizeLabels) ? [] : sizeLabels,
    source: `PDF (local) : ${fileName}`,
    photos: [],
    sections: [],
    reader,
  }
  // DERNIER geste : numéroter les titres homonymes sur l'ÉTAT FINAL —
  // après toutes fusions/déduplications ET la normalisation (ids/kinds déjà posés sur
  // les titres bruts, stats/confidence déjà calculées sur les titres reconnus). Le
  // reader et pattern.reader partagent le même objet : lecteur, sommaire et MD voient
  // le même titre numéroté.
  // Section de chaque zone de police de symboles, repérée par son id (posé par la normalisation,
  // inchangé ensuite) : l'orchestrateur y range l'image de la zone (associate.js).
  const symbolZoneSections = []
  work.forEach((sec, i) => {
    const id = reader.sections[i]?.id
    if (sec.symbolZone && id) symbolZoneSections.push({ page: sec.symbolZone.page + 1, id, titles: sec.symbolZone.titles })
  })
  // Diagrammes réservés à des tailles : où est leur titre, pour y ranger leur image (index.js).
  const chartSections = []
  work.forEach((sec, i) => {
    const { id, sizes } = reader.sections[i] || {}
    if (sec.kind === 'diagramme' && sizes && sec.titleLine) {
      chartSections.push({ page: sec.page + 1, y: sec.titleLine.y ?? 0, title: String(sec.titleLine.text).trim(), id })
    }
  })
  numberDuplicateSectionTitles(reader.sections)
  // Défaut à 2 exemplaires (manche/membre/oreille seuls, trio chaussette) : après la
  // normalisation, qui conserve `copies`; le reader est déjà partagé avec pattern.reader.
  reader.sections = applyPairedDefaults(reader.sections)
  // Débuts des sous-titres de chapitre (chapters.js) : leurs photos vont en galerie (associate.js).
  const chapterStarts = sections.filter((s) => s.chapterEntry).map((s) => ({ page: s.page, y: s.titleLine?.y ?? 0 }))
  // Et leurs fins : où commence chaque partie, par son id. Le texte du titre ne suffit pas, il manque
  // quand le tricot reprend par un rang et il ne se retrouve plus quand il est renuméroté (« (2) »).
  const chapterEnds = []
  work.forEach((sec, i) => {
    const id = reader.sections[i]?.id
    const from = sec.chapterEnd || sec.titleLine
    if (chapterStarts.length && !sec.chapterEntry && from && id) chapterEnds.push({ page: sec.page, y: from.y ?? 0, id })
  })
  // Place du titre de chaque section dans le PDF : une légende de même texte plus loin n'est pas ce titre.
  const sectionStarts = work.flatMap((sec, i) =>
    sec.titleLine && reader.sections[i]?.id ? [{ page: sec.page, y: sec.titleLine.y ?? 0, id: reader.sections[i].id }] : [])
  // Ces textes sont comparés plus loin aux lignes sans séparateur : ils le perdent aussi.
  return { pattern, reader, warnings: stripCountMarks(warnings), confidence, stats, blocking, symbolZoneSections: stripCountMarks(symbolZoneSections), chartSections: stripCountMarks(chartSections), chapterStarts, chapterEnds, sectionStarts }
}
