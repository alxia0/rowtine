import { describe, it, expect } from 'vitest'
import { isSpacedTitle, isSizeOnlyLine, segmentSections, EXPLANATION_COLON_RE, kindForTitle } from '@/utils/pdf-import/segment'
import { buildReaderFromPages } from '@/utils/pdf-import/assemble'

// Lignes REELLES de Mia Cardigan (English) v1.1. modalGap = 13 (interligne mesure),
// gap de paragraphe mesure entre 26,6 et 28,1.
const L = (text, o = {}) => ({ text, size: 11, bold: false, y: 0, ...o })
const SUITE = L('Now work back and forth in stockinette stitch over the front')
const MODAL = 13

describe('isSpacedTitle — point final sur un titre tres court', () => {
  it('temoin de reference : « All sizes » SANS point est deja un titre', () => {
    expect(isSpacedTitle(L('All sizes'), 26.6, MODAL, SUITE, MODAL)).toBe(true)
  })

  it('« All sizes. » AVEC point devient un titre', () => {
    expect(isSpacedTitle(L('All sizes.'), 26.6, MODAL, SUITE, MODAL)).toBe(true)
  })

  it('une vraie phrase courte reste du texte', () => {
    expect(isSpacedTitle(L('Break the yarn.'), 26.6, MODAL, SUITE, MODAL)).toBe(false)
    expect(isSpacedTitle(L('Weave in all ends.'), 26.6, MODAL, SUITE, MODAL)).toBe(false)
  })

  it('une phrase longue a point final reste du texte', () => {
    expect(isSpacedTitle(
      L('Bind off using your preferred bind-off technique.'), 26.6, MODAL, SUITE, MODAL,
    )).toBe(false)
  })

  it('un total de mailles a point final reste du texte', () => {
    expect(isSpacedTitle(L('There are 197 sts.'), 26.6, MODAL, SUITE, MODAL)).toBe(false)
  })

  // Garde isSizeLabelDot (segment.js, ~ligne 469) : le point final n'est tolere QUE sur
  // une etiquette SANS verbe d'action en tete (ACTION_LEAD_RE). Les 2 temoins existants
  // ci-dessus (« Break the yarn. », « Weave in all ends. ») echouent deja sur SIZE_WORD_RE
  // (aucun mot de taille) — ils ne verrouillent donc PAS ce garde. Ces 2 lignes portent a
  // la fois un verbe d'action (« Change », « Work ») ET un mot de taille (« sizes ») :
  // seul ACTION_LEAD_RE les retient hors de l'exception shortLabelDot.
  it('une consigne a verbe d’action ET mot de taille reste du texte (garde ACTION_LEAD_RE)', () => {
    expect(isSpacedTitle(L('Change sizes.'), 26.6, MODAL, SUITE, MODAL)).toBe(false)
    expect(isSpacedTitle(L('Work all sizes.'), 26.6, MODAL, SUITE, MODAL)).toBe(false)
  })
})

describe('isSpacedTitle — tete de colonne (aucun blanc mesurable avant)', () => {
  it('temoin de reference : « Size 4 only: » (3 mots) est deja un titre', () => {
    expect(isSpacedTitle(L('Size 4 only:'), null, MODAL, SUITE, MODAL)).toBe(true)
  })

  it('« Sizes 2 and 5 only: » (5 mots) devient un titre', () => {
    expect(isSpacedTitle(L('Sizes 2 and 5 only:'), null, MODAL, SUITE, MODAL)).toBe(true)
  })

  it('« Sizes 8, 9, 10, and 11 only: » (7 mots) devient un titre', () => {
    expect(isSpacedTitle(L('Sizes 8, 9, 10, and 11 only:'), null, MODAL, SUITE, MODAL)).toBe(true)
  })

  it('une phrase longue en tete de colonne reste du texte', () => {
    expect(isSpacedTitle(
      L('Now work back and forth in stockinette stitch over the front and back'),
      null, MODAL, SUITE, MODAL,
    )).toBe(false)
  })
})

// Cas reel lucent-sweater-en (banc, patron a 9 tailles reparties en 1 taille nue +
// 2 groupes de 4 : XS (S, M, L, XL) (2XL, 3XL, 4XL, 5XL)). Deux etiquettes JUMELLES de la
// meme construction, l'une avec la taille nue retenue (« Sizes XS (...) only: »), l'autre
// avec la taille nue EXCLUE et donc remplacee par un tiret (« Sizes - (...) only: ») —
// jumelles au sens structurel (meme contexte : juste apres un « Rows N-M: ... » dans le
// corps BACK+FRONT), mais de longueur textuelle differente selon la longueur des codes de
// taille qu'elles enumerent. Avant le correctif, le plafond generique (42 caracteres)
// promouvait la forme courte (41/42 caracteres) en section H2 autonome tout en laissant la
// forme longue (44/45 caracteres) en simple annotation dans la section courante — deux
// traitements incoherents pour la meme construction. gap != null (paragraphe en milieu de
// page, contrairement au bloc « tete de colonne » ci-dessus) : c'est la branche reellement
// empruntee par ces etiquettes dans le PDF reel (pas en tete de page/colonne).
describe('isSpacedTitle — etiquette « Sizes ... only: » a 9 tailles (lucent-sweater-en, plafond de longueur)', () => {
  it('la forme courte (taille nue EXCLUE, tiret) est deja un titre avant le correctif', () => {
    expect(isSpacedTitle(
      L('Sizes - (S, M, L, XL) (-, 3XL, -, -) only:'), 26.6, MODAL, SUITE, MODAL,
    )).toBe(true)
  })

  it('la forme jumelle plus longue (taille nue XS retenue) devient AUSSI un titre (regression corrigee)', () => {
    expect(isSpacedTitle(
      L('Sizes XS (-, -, -, -) (2XL, -, 4XL, 5XL) only:'), 26.6, MODAL, SUITE, MODAL,
    )).toBe(true)
  })

  it('la seconde paire du meme document (row 9, chart) est traitee de la meme facon', () => {
    expect(isSpacedTitle(
      L('Sizes - (-, M, L, -) (-, 3XL, 4XL, -) only:'), 26.6, MODAL, SUITE, MODAL,
    )).toBe(true)
    expect(isSpacedTitle(
      L('Sizes XS (S, -, -, XL) (2XL, -, -, 5XL) only:'), 26.6, MODAL, SUITE, MODAL,
    )).toBe(true)
  })

  // Negatif discriminant : le plafond relache (65) reste BORNE — une vraie phrase de prose,
  // meme si elle commence par un mot de taille suivi de « only » plus loin (collision
  // lexicale), ne doit pas devenir un titre simplement parce qu'elle est sous ce plafond.
  it('non-regression : une phrase de prose sous le plafond relache reste du texte', () => {
    expect(isSpacedTitle(
      L('Sizes vary quite a bit across brands, so only trust your own gauge swatch here.'),
      26.6, MODAL, SUITE, MODAL,
    )).toBe(false)
  })

  // Negatif discriminant : sans le « : » final, sizeVariantLead ne s’arme pas — la ligne
  // retombe sur le plafond generique (42) et une etiquette qui le depasse reste du texte,
  // exactement comme avant le correctif. Prouve que la relaxation est bien restreinte au
  // deux-points, pas une exception generale au motif « Sizes ... only ».
  it('non-regression : sans « : » final, le plafond generique (42) s’applique toujours', () => {
    expect(isSpacedTitle(
      L('Sizes XS (-, -, -, -) (2XL, -, 4XL, 5XL) only'), 26.6, MODAL, SUITE, MODAL,
    )).toBe(false)
  })

  // Revue (Important 1) : le relachement ne valait QUE pour la branche generale
  // (gap != null, paragraphe en milieu de page). La branche « tete de colonne/page »
  // (gap == null) porte son PROPRE plafond de repli (l.837 et suivantes de segment.js), non
  // relache par le premier correctif — memes deux etiquettes JUMELLES, MEME incoherence
  // reapparue sous gap == null. Les etiquettes reelles de lucent-sweater-en sont toutes en
  // gap != null (verifie par le fix precedent), donc ce chemin n'etait pas expose sur CE
  // PDF — mais rien ne garantit qu'un futur PDF du corpus ne place pas la meme construction
  // en tete de page/colonne, d'ou ce test dedie.
  it('la meme incoherence existait sous gap == null (tete de colonne) — corrigee aussi', () => {
    expect(isSpacedTitle(
      L('Sizes - (S, M, L, XL) (-, 3XL, -, -) only:'), null, MODAL, SUITE, MODAL,
    )).toBe(true)
    expect(isSpacedTitle(
      L('Sizes XS (-, -, -, -) (2XL, -, 4XL, 5XL) only:'), null, MODAL, SUITE, MODAL,
    )).toBe(true)
  })

  // Revue (Important 2) : negatif discriminant reel — une phrase de PROSE qui contient
  // incidemment le vocabulaire « Sizes ... only » ET se termine par « : » ET tombe DANS la
  // fenetre relachee (43-65 caracteres) matchait encore SIZE_VARIANT_TITLE_RE avant l'ajout
  // de SIZE_VARIANT_GROUP_RE — seule l'heuristique de blanc (1,7×modalGap) s'y opposait,
  // insuffisante seule puisqu'un vrai blanc precede n'importe quel nouveau paragraphe (d'ou
  // gap=26.6 ici, un vrai blanc de paragraphe mesure, pas une fixture degeneree). Sans un
  // vrai groupe parenthese de codes de taille courts dans la ligne, elle est promue a tort.
  it('non-regression : une phrase de prose avec un vrai blanc de paragraphe et un « : » final reste du texte (pas de groupe de tailles)', () => {
    expect(isSpacedTitle(
      L('Sizes for this pattern are only approximate:'), 26.6, MODAL, SUITE, MODAL,
    )).toBe(false)
  })
})

describe('segmentSections — un titre de tete de colonne (Tache 4) immediatement suivi d’un vrai titre ne se perd pas', () => {
  // Cas reel corpus (knit-baby-hat-cotton-fr-9ffabfc0, regression trouvee au banc corpus
  // 3234 PDF de la Tache 4) : le bandeau de vente croisee « Obtenez votre fil et vos
  // accessoires ici: » (40 caracteres, finit par « : », gap == null car meme tete de
  // colonne) est desormais promu par la branche elargie de la Tache 4. Mais la ligne
  // SUIVANTE, « Abreviations », est elle-meme un VRAI titre (gras) : la section ouverte
  // par le bandeau serait donc a 0 ligne, et son titre reduit a une remarque de la section
  // suivante (mergeEmptyTitledSections, assemble.js).
  it('un titre en tete de colonne fini par « : » suivi d’un titre fort ne s’ouvre pas et son texte survit', () => {
    const pages = [[
      L('Matériel', { bold: true, size: 13, y: 900 }),
      L('50 (50) 50 g Hobbii Rainbow', { y: 887 }),
      L('Pompon- 10 cm', { y: 874 }),
      L('Obtenez votre fil et vos accessoires ici:', { y: 0 }),
      L('Abréviations', { bold: true, size: 13, y: 0 }),
      L('m: maille', { y: 0 }),
    ]]
    const secs = segmentSections(pages)
    // Le bandeau ne doit jamais former sa propre section (elle serait vide, jetee en
    // silence) : aucune section ne porte ce titre.
    expect(secs.find((s) => s.title.trim() === 'Obtenez votre fil et vos accessoires ici')).toBeFalsy()
    // Ne jamais perdre l'info : le texte verbatim du bandeau doit survivre quelque part.
    const allText = secs.flatMap((s) => s.lines.map((l) => l.text)).join('\n')
    expect(allText).toContain('Obtenez votre fil et vos accessoires ici:')
    // « Abréviations » doit rester un vrai titre, avec son contenu.
    const abbr = secs.find((s) => s.title.trim() === 'Abréviations')
    expect(abbr).toBeTruthy()
    expect(abbr.lines.map((l) => l.text)).toEqual(['m: maille'])
  })
})

describe('segmentSections — curRescuableIfEmptied protege une vraie rubrique de reference', () => {
  // Cas reel corpus (flamingo-love-blanket-de-f1f48ccf, regression trouvee au banc corpus
  // 3234 PDF de la Tache 4, tour 3) : une simple liste de coloris de fil en tete de page
  // (« Sunflower (#36) - 1 Knäuel ») est classee `strongTitle` par isTitleLine (gras)
  // SANS etre un vrai titre — kindForTitle n'y reconnait aucun mot-cle (kind=null). Si
  // cette section fantome est protegee contre le vidage au meme titre qu'une VRAIE section
  // (cf. « Body »/« Sleeves » ci-dessous), le VRAI titre de glossaire qui suit
  // (« Abréviations: », lui aussi en tete de colonne) ne peut plus s'ouvrir : ses
  // entrees (212 dans le PDF reel) se retrouvent avalees sous le faux titre. Ce temoin
  // verifie que curRescuableIfEmptied distingue les deux cas : la fausse section (kind
  // null) ne doit PAS etre protegee, la vraie rubrique Abreviations doit s'ouvrir et
  // garder ses entrees. Coordonnees Y : « Sunflower... » et « Abreviations: » PARTAGENT
  // la meme ordonnee (900) pour reproduire gap == null (tete de colonne, aucun blanc
  // mesurable), comme dans le PDF reel — les entrees qui suivent portent un pas de 13 pour
  // rester coherentes avec le reste du fichier, meme si cette branche d'isSpacedTitle
  // (plafond etroit, court titre) ne depend pas du modalGap.
  it('une fausse section sans kind ne bloque pas la vraie rubrique Abreviations qui suit', () => {
    const page0 = [L('Intro', { bold: true, size: 13, y: 900 })]
    const page1 = [
      L('Sunflower (#36) - 1 Knäuel', { bold: true, size: 13, y: 900 }),
      L('Abréviations:', { y: 900 }),
      L('m: maille', { y: 887 }),
      L('end: endroit', { y: 874 }),
      L('env: envers', { y: 861 }),
    ]
    const secs = segmentSections([page0, page1])
    const abbr = secs.find((s) => s.title.trim() === 'Abréviations')
    expect(abbr).toBeTruthy()
    expect(abbr.lines.length).toBeGreaterThan(0)
    expect(abbr.lines.map((l) => l.text)).toEqual([
      'm: maille',
      'end: endroit',
      'env: envers',
    ])
  })
})

describe('segmentSections — emptiesPrecedingSection (garde emptiesPrecedingSection)', () => {
  // Cas reel Mia Cardigan (section Yoke) : le titre « Body » n'a qu'UNE seule ligne de
  // contenu, « All sizes. » — la promouvoir en titre laisserait « Body » a 0 ligne, que
  // mergeEmptyTitledSections (assemble.js) reduit alors a une remarque. Coordonnees Y reelles pour que le gap de paragraphe
  // (26,6, mesure) et le modalGap (13, interligne mesure) soient calcules par
  // modalLineGap/gaps comme dans le moteur, pas des valeurs a 0 qui desarmeraient
  // isSpacedTitle en amont (gap == null).
  //
  // Deux pieges trouves en construisant ce temoin (a documenter pour la prochaine fois
  // qu'un temoin segmentSections est ecrit) :
  //  1. modalLineGap balaie TOUTES les pages. Une seule page avec « Body »/« All sizes. »
  //     en tete produit UN SEUL echantillon de petit gap (13) contre un de grand gap (27,
  //     le paragraphe avant « All sizes. ») — a effectif egal, modalLineGap garde le
  //     PREMIER rencontre (pas de departage), qui peut devenir le grand gap et desarmer
  //     isSpacedTitle (gap >= 1,7×modalGap echoue). Il faut assez de lignes de contenu
  //     APRES pour que le petit gap (13) domine clairement en effectif.
  //  2. Une mini-section (<=4 lignes, kind inconnu, pas tout-caps) EN PAGE 0 est
  //     retrogradee dans la section precedente par un mecanisme SEPARE (rescapage des
  //     etiquettes de boite, plus bas dans segmentSections) — meme AVEC emptiesPrecedingSection
  //     desarme, cet autre mecanisme masque le defaut en repliant quand meme « All sizes »
  //     dans « Body ». D'ou les 2 pages ci-dessous : « Body » sur la page 1 (pas 0) evite
  //     ce chemin parasite et isole vraiment le garde teste.
  it('promouvoir « All sizes. » ne vide pas la section qui precede', () => {
    const page0 = [
      L('Intro', { bold: true, size: 13, y: 900 }),
    ]
    const page1 = [
      L('Body', { bold: true, size: 13, y: 900 }),
      L('All sizes.', { y: 873.4 }),
      L('Work back and forth in stockinette stitch over the front and back.', { y: 860.4 }),
      L('and in the broken rib textured pattern down each side of the.', { y: 847.4 }),
      L('third filler line here for padding purposes only please.', { y: 834.4 }),
      L('fourth filler line here for padding purposes only too please.', { y: 821.4 }),
    ]
    const secs = segmentSections([page0, page1])
    const body = secs.find((s) => s.title.trim() === 'Body')
    expect(body).toBeTruthy()
    expect(body.lines.length).toBeGreaterThan(0)
  })
})

describe('segmentSections — point final retire du titre promu (garde segment.js ~ligne 825)', () => {
  // Meme etiquette « All sizes. » que ci-dessus, mais PAS en toute premiere ligne de
  // « Body » cette fois (une ligne de consigne l'y precede) : emptiesPrecedingSection ne
  // s'arme donc pas, « All sizes. » est promue en SECTION A PART ENTIERE — c'est ce
  // chemin-la, et lui seul, qui passe par le retrait du point final (cur.title =
  // line.text...replace(/\s*\.\s*$/, '')). Sans ce retrait, le titre promu reste
  // « All sizes. » (point compris) au lieu de « All sizes » (ideal mesure).
  it('« All sizes. » promue en section garde son titre SANS le point final', () => {
    const page0 = [L('Intro', { bold: true, size: 13, y: 900 })]
    const page1 = [
      L('Body', { bold: true, size: 13, y: 900 }),
      L('Work in stockinette until piece measures desired length here now.', { y: 887 }),
      L('All sizes.', { y: 860.4 }),
      L('Work back and forth in stockinette stitch over the front and back.', { y: 847.4 }),
      L('and in the broken rib textured pattern down each side of the.', { y: 834.4 }),
      L('third filler line here for padding purposes only please.', { y: 821.4 }),
      L('fourth filler line here for padding purposes only too please.', { y: 808.4 }),
    ]
    const secs = segmentSections([page0, page1])
    expect(secs.map((s) => s.title.trim())).toEqual(['Intro', 'Body', 'All sizes'])
  })
})

describe('isSpacedTitle — phrase de transition', () => {
  it('« Decrease rounds are worked as follows » reste du texte', () => {
    expect(isSpacedTitle(
      L('Decrease rounds are worked as follows'), 27.8, MODAL, SUITE, MODAL,
    )).toBe(false)
  })

  it('un vrai titre court reste un titre', () => {
    expect(isSpacedTitle(L('Button Band'), 27.8, MODAL, SUITE, MODAL)).toBe(true)
    expect(isSpacedTitle(L('Sleeves'), 27.8, MODAL, SUITE, MODAL)).toBe(true)
    expect(isSpacedTitle(L('Buttonholes'), 27.8, MODAL, SUITE, MODAL)).toBe(true)
  })
})

describe('segmentSections — une annonce de couleur de fil ne vide pas le vrai titre de pièce (gingerbread-doll-en-68a5ddbc)', () => {
  // Cas reel corpus (gingerbread-doll-en-68a5ddbc, 27/08) : le PDF porte
  // systematiquement un titre de piece gras/grande police (« Head », « Cheeks (Make 2) »,
  // « Hood », « Bow ») suivi IMMEDIATEMENT d'une ligne d'annonce de couleur (« In nude »,
  // « In pink yarn », « In brown », « In pastel mint ») sur une seule ligne, sans aucun rang
  // entre les deux. Le blanc de paragraphe avant l'annonce de couleur (mesure ~27-30 sur ce
  // PDF reel, modalGap ~14) depasse le seuil 1,7×modalGap d'isSpacedTitle : l'annonce de
  // couleur etait promue a tort en titre, videant la vraie section (« Head » a 0 ligne),
  // reduite a une remarque par mergeEmptyTitledSections. Reproduit
  // ici avec « Head »/« In nude », le cas le plus simple des quatre.
  it('« In nude » reste une ligne de « Head », jamais un titre a part', () => {
    const page0 = [L('Intro', { bold: true, size: 13, y: 900 })]
    const page1 = [
      L('Head', { bold: true, size: 13, y: 900 }),
      L('In nude', { y: 873 }),
      L('Start with a magic ring.', { y: 860 }),
      L('R 1: 6 sc in the magic ring (6)', { y: 847 }),
      L('R 2: [1 inc] x6 (12)', { y: 834 }),
      L('R 3: [1 sc, 1 inc] x6 (18)', { y: 821 }),
    ]
    const secs = segmentSections([page0, page1])
    const head = secs.find((s) => s.title.trim() === 'Head')
    expect(head).toBeTruthy()
    expect(head.lines.map((l) => l.text)).toEqual([
      'In nude',
      'Start with a magic ring.',
      'R 1: 6 sc in the magic ring (6)',
      'R 2: [1 inc] x6 (12)',
      'R 3: [1 sc, 1 inc] x6 (18)',
    ])
    expect(secs.find((s) => s.title.trim() === 'In nude')).toBeFalsy()
  })

  // Variante avec un titre de piece a parenthese (« Cheeks (Make 2) ») dont l'annonce de
  // couleur porte en plus le mot « yarn » (« In pink yarn ») : sans le garde, cette ligne
  // ouvrait a tort une section referee « fil » (isFilKeywordCollision, cf. kindForTitle),
  // puis la soupape ROW_START_RE (segment.js, section abbr/materiel/echantillon/fil) la
  // remplacait au premier rang venu par un titre generique « Instructions » — perte du
  // titre ET de l'annonce de couleur, pas seulement une promotion a tort.
  it('« In pink yarn » reste une ligne de « Cheeks (Make 2) », jamais une section « fil » ni « Instructions »', () => {
    const page0 = [L('Intro', { bold: true, size: 13, y: 900 })]
    const page1 = [
      L('Cheeks (Make 2)', { bold: true, size: 13, y: 900 }),
      L('In pink yarn', { y: 873 }),
      L('Start with a magic ring.', { y: 860 }),
      L('R 1: 6 sc in the ring (6)', { y: 847 }),
      L('Finish with 1 sl st in the first sc.', { y: 834 }),
      L('Weave in ends and leave a long tail for attaching.', { y: 821 }),
    ]
    const secs = segmentSections([page0, page1])
    const cheeks = secs.find((s) => s.title.trim() === 'Cheeks (Make 2)')
    expect(cheeks).toBeTruthy()
    expect(cheeks.ref).toBeFalsy()
    expect(cheeks.lines.map((l) => l.text)).toEqual([
      'In pink yarn',
      'Start with a magic ring.',
      'R 1: 6 sc in the ring (6)',
      'Finish with 1 sl st in the first sc.',
      'Weave in ends and leave a long tail for attaching.',
    ])
    expect(secs.find((s) => s.title.trim() === 'In pink yarn')).toBeFalsy()
    expect(secs.find((s) => s.title.trim() === 'Instructions')).toBeFalsy()
  })

  // 3e variante (revue de code, chemin b) : un titre de piece a parenthese ET a mot-cle
  // RECONNU par kindForTitle (« Arms (Make 2) » -> kind 'membre'), suivi d'une annonce de
  // couleur SANS collision « fil » (« In white », pas « yarn »). Avant le garde, ce cas
  // etait reduit par assemble.js a une simple note fusionnee dans la section SUIVANTE — deux
  // pieces differentes (ex. « Head » et « Arms (Make 2) », toutes deux en « In nude »)
  // devenaient alors indiscernables dans la liste des sections (meme titre de heading).
  // Ce temoin verifie que le garde couvre aussi CE chemin : « Arms (Make 2) » reste son
  // propre titre de section, avec « In white » en 1ere ligne de contenu — jamais videe ni
  // fusionnee dans une section voisine.
  it('« In white » reste une ligne de « Arms (Make 2) » (titre a parenthese et kind reconnu), jamais une note fusionnee ailleurs', () => {
    const page0 = [L('Intro', { bold: true, size: 13, y: 900 })]
    const page1 = [
      L('Arms (Make 2)', { bold: true, size: 13, y: 900 }),
      L('In white', { y: 873 }),
      L('Start with a magic ring.', { y: 860 }),
      L('R 1: 6 sc in the magic ring (6)', { y: 847 }),
      L('R 2-3: 6 sc (2 rounds, 6)', { y: 834 }),
      L('Weave in ends and leave a long tail for sewing on the arms.', { y: 821 }),
    ]
    const secs = segmentSections([page0, page1])
    const arms = secs.find((s) => s.title.trim() === 'Arms (Make 2)')
    expect(arms).toBeTruthy()
    expect(arms.lines.map((l) => l.text)).toEqual([
      'In white',
      'Start with a magic ring.',
      'R 1: 6 sc in the magic ring (6)',
      'R 2-3: 6 sc (2 rounds, 6)',
      'Weave in ends and leave a long tail for sewing on the arms.',
    ])
    expect(secs.find((s) => s.title.trim() === 'In white')).toBeFalsy()
    // Aucune note de secours « **Arms (Make 2)** » ne doit fuiter ailleurs (mergeEmptyTitledSections,
    // assemble.js, ne s'en mele meme pas : la section n'est jamais vide a ce stade).
    const allText = secs.flatMap((s) => s.lines.map((l) => l.text)).join('\n')
    expect(allText).not.toContain('**Arms (Make 2)**')
  })
})

describe('isSpacedTitle — tête de page, titre à tête MAJUSCULE suivi d’une précision entre parenthèses (capsLead)', () => {
  // Cas réel corpus (peacock-shawl-in-kid-silk-en-56e7da11, 27/08) : « PEACOCK
  // PATTERN (aka wave pattern) » ouvre la page 3 du PDF, bold=false et de la MÊME taille
  // que le corps (isTitleLine la rejette donc aussi) — seul ce repli par espacement peut
  // la promouvoir. gap=null (toute première ligne d'une page, aucun blanc mesurable) :
  // AVANT correctif, la branche « tête de colonne/page » plafonnait à 32 caractères ET
  // 4 mots SANS jamais consulter capsLead (contrairement à la branche générale, qui
  // relâche déjà ce plafond à 70 caractères pour un titre à tête MAJUSCULE) — 34
  // caractères et 5 mots la faisaient échouer, et la définition du point (4 rangs)
  // tombait comme simple contenu de la section précédente au lieu d'ouvrir la sienne.
  it('« PEACOCK PATTERN (aka wave pattern) » (34 car., 5 mots) devient un titre en tête de page', () => {
    expect(isSpacedTitle(L('PEACOCK PATTERN (aka wave pattern)'), null, MODAL, SUITE, MODAL)).toBe(true)
  })

  // Témoin de non-régression : SANS le signal capsLead (pas de tête d'au moins 4
  // majuscules consécutives), le plafond étroit (32 caractères / 4 mots) reste
  // inchangé — une phrase ordinaire à majuscule initiale simple, même de longueur et
  // de nombre de mots comparables, ne doit toujours pas être promue en tête de page.
  it('sans capsLead, une phrase comparable (majuscule simple en tête) reste du texte', () => {
    expect(isSpacedTitle(L('Continue working in the pattern as set'), null, MODAL, SUITE, MODAL)).toBe(false)
  })
})

describe('segmentSections — un titre en tête de page (capsLead) ne se fait plus avaler par le bandeau qui précède (peacock-shawl-in-kid-silk-en-56e7da11)', () => {
  // Reproduction resserrée du PDF réel : « Hashtags for social media » (vrai titre de
  // bruit de page, grande police 14 contre un corps à 11) ouvre la fin de la page 2,
  // suivi du bandeau de hashtags. La définition du point « PEACOCK PATTERN (aka wave
  // pattern) » et ses 4 rangs ouvrent la page 3 SUIVANTE (gap=null, cf. ci-dessus).
  // AVANT correctif : faute de titre reconnu, ces 4 rangs tombaient comme simple
  // contenu de la section « Hashtags for social media » au lieu d'ouvrir leur propre
  // section — perte de la structure la plus utile du patron (bloquant, retour banc).
  const page0 = [L('Intro', { bold: true, size: 13, y: 900 })]
  const page1 = [
    L('Hashtags for social media', { size: 14, y: 900 }),
    L('#hobbiidesign #hobbiipeacockshawl', { y: 887 }),
  ]
  const page2 = [
    L('PEACOCK PATTERN (aka wave pattern)', { y: 900 }),
    L('Row 1: k all st', { y: 882 }),
    L('Row 2: p all st', { y: 864 }),
    L('Row 3: some pattern instruction here today.', { y: 846 }),
    L('Row 4: k all st', { y: 828 }),
  ]

  it('« PEACOCK PATTERN (aka wave pattern) » ouvre sa propre section, avec ses 4 rangs', () => {
    const secs = segmentSections([page0, page1, page2])
    const peacock = secs.find((s) => s.title.trim() === 'PEACOCK PATTERN (aka wave pattern)')
    expect(peacock).toBeTruthy()
    expect(peacock.lines.map((l) => l.text)).toEqual([
      'Row 1: k all st',
      'Row 2: p all st',
      'Row 3: some pattern instruction here today.',
      'Row 4: k all st',
    ])
    const hashtags = secs.find((s) => s.title.trim() === 'Hashtags for social media')
    expect(hashtags).toBeTruthy()
    expect(hashtags.lines.map((l) => l.text)).not.toContain('Row 1: k all st')
  })
})

describe('isSpacedTitle — phrase de titre en tête de page démarrant par un mot-clé générique d’instructions (bug1, knit-dishcloth-basket-stitch-de-3163a83e)', () => {
  it('« Anleitung – Siehe … : » (73 caractères) devient un titre malgré sa longueur', () => {
    expect(isSpacedTitle(
      L('Anleitung – Siehe Beschreibung mit Bildern weiter unten in der Anleitung:'),
      null, MODAL, SUITE, MODAL,
    )).toBe(true)
  })

  // Non discriminant en soi (cette phrase dépassait déjà le plafond de 42 caractères
  // avant ce correctif — elle échouait donc pour la même raison sans lui) : garde de
  // NON-EXTENSION du périmètre, pour prouver que le relâchement du plafond reste bien
  // réservé au mot-clé générique et ne s'étend pas à toute phrase longue en tête de page.
  it('une phrase longue en tête de page qui ne démarre PAS par ce mot-clé reste du texte', () => {
    expect(isSpacedTitle(
      L('Nun mit den Nadeln in dieser Reihenfolge weiterstricken bis zum Ende:'),
      null, MODAL, SUITE, MODAL,
    )).toBe(false)
  })

  it('« Anleitung » sans « : » final reste du texte (le repli exige la ponctuation d’étiquette)', () => {
    expect(isSpacedTitle(
      L('Anleitung – Siehe Beschreibung mit Bildern weiter unten in der Anleitung'),
      null, MODAL, SUITE, MODAL,
    )).toBe(false)
  })
})

describe('isSpacedTitle — formule de politesse finale allemande jamais promue en titre (bug2, knit-dishcloth-basket-stitch-de-3163a83e)', () => {
  it('« Viel Spass☺ » précédée d’un grand blanc reste du texte', () => {
    expect(isSpacedTitle(L('Viel Spass☺'), 58, MODAL, SUITE, MODAL)).toBe(false)
  })

  // Témoin discriminant (revue) : SANS ponctuation finale, pour prouver que
  // c'est bien isClosingFormula qui bloque la promotion — pas SENTENCE_END_RE, qui aurait
  // déjà rejeté un témoin finissant par « ! » (comme « Viel Spaß beim Stricken! », cité
  // dans actionable-prose.js) sans jamais passer par ce garde. Cette même phrase (« Viel
  // Spaß… », orthographe allemande avec « ß ») a aussi servi à découvrir un bug réel dans
  // CLOSING_FORMULA_RE : son « \b » final ne matche jamais juste après un « ß » (non
  // reconnu comme caractère de mot par \b en JS sans portée Unicode) suivi d'un espace —
  // l'orthographe allemande ne déclenchait donc JAMAIS ce garde avant sa réécriture en
  // « (?!\p{L}) ».
  it('« Viel Spaß beim Stricken » (orthographe allemande, SANS ponctuation finale) reste du texte', () => {
    expect(isSpacedTitle(L('Viel Spaß beim Stricken'), 58, MODAL, SUITE, MODAL)).toBe(false)
  })

  it('« Viel Spass beim Häkeln » (orthographe suisse, SANS ponctuation finale) reste du texte', () => {
    expect(isSpacedTitle(L('Viel Spass beim Häkeln'), 58, MODAL, SUITE, MODAL)).toBe(false)
  })

  // Garde de précision (négatif) : un titre qui démarre par les mêmes lettres mais PAS le
  // même mot (« Spassig », adjectif allemand courant, pas « Spass »/« Spaß ») n'est PAS une
  // formule de clôture et doit rester promouvable normalement — sinon CLOSING_FORMULA_RE
  // serait un simple préfixe « viel spa », pas le mot-clé mesuré.
  it('« Viel Spassig ist das Muster » (mot différent, pas une formule de clôture) devient un titre', () => {
    expect(isSpacedTitle(L('Viel Spassig ist das Muster'), 58, MODAL, SUITE, MODAL)).toBe(true)
  })
})

describe('segmentSections — le montage et les rangs réels ouvrent leur propre section « Anleitung » au lieu de rester engloutis dans « Randmasche » (bug1, knit-dishcloth-basket-stitch-de-3163a83e)', () => {
  // Reproduction resserrée du PDF réel : « Randmasche: » (définition de glossaire, page 1)
  // est immédiatement suivie, sur la page 2, de la ligne d'instructions réelle « Anleitung
  // – Siehe … : » puis du montage et des rangs 1-12. AVANT correctif, cette ligne dépassait
  // le plafond de longueur d'isSpacedTitle (73 caractères) et restait absorbée par la
  // section « Randmasche » précédente — montage et rangs classés {other} sous un titre de
  // glossaire, jamais cochables comme travail.
  const page0 = [
    L('Randmasche:', { y: 500 }),
    L('1 Umschlag, 1 M li abheben (mit der rechten', { y: 484 }),
    L('Würfelmuster: teilbar durch 8+2 M', { y: 452 }),
  ]
  const page1 = [
    L('Anleitung – Siehe Beschreibung mit Bildern weiter unten in der Anleitung:', { y: 900 }),
    L('66 M anschlagen.', { y: 884 }),
    L('1. Reihe: 1 Randmasche, (4 re, 4 li) im Wechsel bis auf 1 M, 1 re.', { y: 868 }),
  ]

  it('« Anleitung – … » ouvre sa propre section avec le montage et le rang 1', () => {
    const secs = segmentSections([page0, page1], { isGerman: true })
    const anleitung = secs.find((s) =>
      s.title.trim() === 'Anleitung – Siehe Beschreibung mit Bildern weiter unten in der Anleitung',
    )
    expect(anleitung).toBeTruthy()
    expect(anleitung.lines.map((l) => l.text)).toEqual([
      '66 M anschlagen.',
      '1. Reihe: 1 Randmasche, (4 re, 4 li) im Wechsel bis auf 1 M, 1 re.',
    ])
    const randmasche = secs.find((s) => s.title.trim() === 'Randmasche')
    expect(randmasche).toBeTruthy()
    expect(randmasche.lines.map((l) => l.text)).not.toContain('66 M anschlagen.')
  })
})

describe('segmentSections — la formule de politesse finale n’ouvre plus de fausse section et l’étape 4 reste dans « Beschreibung - Abketten » (bug2, knit-dishcloth-basket-stitch-de-3163a83e)', () => {
  // Reproduction resserrée du PDF réel : la formule de clôture « Viel Spass☺ » tombe entre
  // l'étape 3 (TIPP) et l'étape 4 finale du rabattage, avec un grand blanc de paragraphe
  // devant elle (bloc centré en bas de page). AVANT correctif, ce blanc suffisait à la
  // promouvoir en titre de section fantôme « Viel Spass☺ », sous lequel l'étape 4 finale
  // (dernière consigne RÉELLE du patron) se retrouvait égarée.
  const page0 = [
    L('Beschreibung - Abketten:', { y: 900 }),
    L('3. TIPP. Falls die letzte Masche zu locker wird,', { y: 800 }),
    L('kann sie mit der Randmasche der vorigen Reihe zusammengestrickt werden.', { y: 784 }),
    L('Viel Spass☺', { y: 726 }),
    L('4. Die letzte Masche lang ziehen, Faden abschneiden und vernähen.', { y: 600 }),
  ]

  it('aucune section « Viel Spass☺ » ne s’ouvre ; l’étape 4 reste dans « Beschreibung - Abketten »', () => {
    const secs = segmentSections([page0], { isGerman: true })
    expect(secs.find((s) => s.title.trim() === 'Viel Spass☺')).toBeFalsy()
    const abketten = secs.find((s) => s.title.trim() === 'Beschreibung - Abketten')
    expect(abketten).toBeTruthy()
    expect(abketten.lines.map((l) => l.text)).toContain(
      '4. Die letzte Masche lang ziehen, Faden abschneiden und vernähen.',
    )
  })
})

describe('segmentSections — grilles appariées (V2a-T2) : une rangée pairedRow n’est jamais un titre d’espacement', () => {
  // Cas réel loupy p4 (ravelry, corpus-web) : readPairedGrid (T1) rend la grille
  // d'abréviations 2×2 en UN flux « clé1 def1 » puis « clé2 def2 » par rangée Y — la
  // ligne de colonne 2 suit sa jumelle à Y IDENTIQUE, donc gap NUL, donc « tête de
  // colonne » aux yeux d'isSpacedTitle : chaque clé courte de la 2ᵉ colonne (« REP
  // repeat », 11 caractères, 2 mots) était promue en titre de section et le glossaire
  // ENTIER se retrouvait éclaté en sections d'une ligne (« ## REP repeat », « ## St st
  // stockinette stitch »…, mesuré aussi sur mini-kawaii p1 : « ## FLO Front Loops
  // Only ») AVANT que le routage abbr d'assemble.js ne puisse le lire en colonnes. Le
  // flag pairedRow (posé par readPairedGrid et par lui seul) est le signal exact : une
  // rangée de grille n'est jamais un titre « par espacement ». Garde SUPPRESS-ONLY au
  // site d'appel, comme measureLabelFollowedByBareValue voisin (isSpacedTitle ne
  // connaît pas le contexte de la ligne) ; strongTitle reste actif — gras/majuscules/
  // grande police restent des signaux fiables, même sur une rangée de grille.
  const L2 = (text, o = {}) => ({ text, size: 12, bold: false, ...o })
  const rows = [
    ['BLCO backwards loop cast on', 'REP repeat'],
    ['CO cast on', 'Sl slip'],
    ['K knit', 'SM stitch marker'],
    ['K2tog knit two together', 'SSK slip slip knit'],
  ]
  const grid = []
  let y = 719
  for (const [c1, c2] of rows) {
    grid.push(L2(c1, { y, pairedRow: true }))
    grid.push(L2(c2, { y, pairedRow: true }))
    y -= 14.4
  }
  const page = [
    L2('Abbreviations key', { y: 737, size: 24 }),
    ...grid,
    L2('Cast On and Yoke', { y: 487, size: 24 }),
    L2('Row 0 (RSA): Cast on 76 sts, placing SM after 15 sts.', { y: 465 }),
  ]

  // Page d'index 1 (comme loupy p4, page 3 réelle) : la rétrogradation isMiniLabel
  // n'arme sa branche « page de garde » (sec.page === 0) ni BOX_REF (abbr n'en fait pas
  // partie) — c'est bien le garde pairedRow qui doit faire le travail, pas le filet.
  const cover = [L2('Stripey Raglan Cardigan', { y: 900, size: 34 })]

  it('la grille ENTIÈRE (les deux colonnes de clés) reste dans LA section abbr, aucune clé promue en titre', () => {
    const secs = segmentSections([cover, page])
    const abbr = secs.find((s) => s.title.trim() === 'Abbreviations key')
    expect(abbr).toBeTruthy()
    expect(abbr.ref).toBe('abbr')
    expect(abbr.lines.map((l) => l.text)).toEqual(grid.map((l) => l.text))
  })

  it('aucune section fantôme « REP repeat »/« SSK slip slip knit » n’est créée', () => {
    const secs = segmentSections([cover, page])
    expect(secs.some((s) => s.title.trim() === 'REP repeat')).toBe(false)
    expect(secs.some((s) => s.title.trim() === 'SSK slip slip knit')).toBe(false)
    // Le vrai titre qui suit la grille ouvre toujours sa section (rien d'avalé).
    const yoke = secs.find((s) => s.title.trim() === 'Cast On and Yoke')
    expect(yoke).toBeTruthy()
    expect(yoke.lines.map((l) => l.text)).toContain(
      'Row 0 (RSA): Cast on 76 sts, placing SM after 15 sts.',
    )
  })
})

// Une phrase allemande coupée après « über » n'est pas un titre (même règle que « unter »).
describe('isSpacedTitle — mot-outil allemand accentué en fin de ligne', () => {
  it('« Den Faden über » en attente de son nom n’est pas promu titre', () => {
    const suite = L('Maschen stricken')
    expect(isSpacedTitle(L('Den Faden unter'), 30, 12, suite, 12, true)).toBe(false)
    expect(isSpacedTitle(L('Den Faden über'), 30, 12, suite, 12, true)).toBe(false)
  })
})

// Croissant Sweater (07/12/2026) : « XS (S, M) (L, XL, 2XL) (3XL, 4XL, 5XL) », 9 pt, non
// gras, juste sous « Sizes: », est TOUT EN CAPITALES (chiffres et parenthèses ne changent pas de
// casse) : promue titre, elle coupait la section Tailles (« ## XS (S, M) … » dans le .md).
// Lignes et y réels de la page 2 ; page de couverture en tête (cf. segment-titre-sizes-only).
describe('ligne des tailles sous « Sizes: » : jamais un titre', () => {
  const T = (text, y) => ({ text, size: 9, bold: false, y })
  const pagesCroissant = () => [
    [{ text: 'CROISSANT SWEATER', size: 24, bold: true, y: 800 }],
    [
      { text: 'Croissant Sweater', size: 20.8, bold: false, y: 796.7 },
      T('Sizes:', 756.6),
      T('XS (S, M) (L, XL, 2XL) (3XL, 4XL, 5XL)', 742.3),
      T('Finished garment measurements:', 713.8),
      T('Bust circumference: 91.5 (101, 110.5) (123, 135.5, 146) (154.5, 163, 173) cm / 36 (39.75, 43.5) (48.5, 53.25,', 699.5),
      T('57.5) (60.75, 64.25, 68)”.', 685.2),
      T('Sleeve length underarm to cuff: 45 cm / 19.75” all sizes (or desired length).', 642.4),
    ],
  ]
  it('aucune section n’a pour titre la ligne des tailles', () => {
    const secs = segmentSections(pagesCroissant())
    // Garde anti-test-vide : « Sizes » ouvre bien sa section.
    expect(secs.some((s) => s.title.trim() === 'Sizes')).toBe(true)
    expect(secs.some((s) => s.title.trim().startsWith('XS (S, M)'))).toBe(false)
  })
  // Corpus (09/12) : hors du cas « Sizes: » puis ligne de tailles, une ligne de tailles seule
  // garde son ancien rôle de titre (Cinnamon Beanie, Amalie Sweater) : son contenu reste sous
  // elle au lieu de remonter en tête du patron.
  it('une ligne de tailles qui ne suit PAS un titre « Sizes: » reste un titre', () => {
    const pages = [
      [{ text: 'BONNET CINNAMON', size: 24, bold: true, y: 800 }],
      [
        T('TAILLE:', 760),
        T('S/M (L/XL) 2XL/3XL', 720),
        T('Tour de tête: 54/56 – 56/58 cm.', 706),
        T('Monter 80 mailles.', 692),
      ],
    ]
    const secs = segmentSections(pages)
    const sec = secs.find((s) => s.title.trim() === 'S/M (L/XL) 2XL/3XL')
    expect(sec).toBeTruthy()
    expect(sec.lines.map((l) => l.text)).toContain('Tour de tête: 54/56 – 56/58 cm.')
  })
  it('isSizeOnlyLine : marqueurs de taille seuls, rien d’autre', () => {
    expect(isSizeOnlyLine('XS (S, M) (L, XL, 2XL) (3XL, 4XL, 5XL)')).toBe(true)
    expect(isSizeOnlyLine('S, M, L')).toBe(true)
    expect(isSizeOnlyLine('M')).toBe(false)
    expect(isSizeOnlyLine('1 (2, 3) 4')).toBe(false)
    expect(isSizeOnlyLine('XL TEE')).toBe(false)
    expect(isSizeOnlyLine('SMALL, MEDIUM')).toBe(false)
  })
})

// Croissant Sweater (07/12/2026) : « Work as follows: », « Distribution of sts: » et « Begin
// working the lower body as follows: » sont des formules d'explication à 9 pt, non grasses, qui
// annoncent des rangs ; l'espacement (interligne 18, blanc de 36 avant elles) les promouvait
// titres et coupait la section : les rangs « Rnd 5: » tombaient dans une section sans nom.
// Lignes et y réels des pages 4 à 7 du PDF. « Front band: » (hors liste fermée) ne change pas.
describe('formules d’explication en « : » : jamais un titre', () => {
  const T = (text, y) => ({ text, size: 9, bold: false, y })
  const rnd = (n, y) => [
    T(`Rnd ${n}: K1 (=raglan), SM,`, y),
    T('M1L, k to m, SM, work row 5 of Chart D to m, SM, k to m, M1R (=sleeve), SM,', y - 18),
    T('M1L, k to m, SM, work row 5 of Chart B to m, SM, k to m, M1R (=back), SM,', y - 36),
    T('M1L, k to m, SM, work row 5 of Chart D to m, SM, k to m, M1R (=sleeve), SM,', y - 54),
  ]
  const page = (extra) => [
    [{ text: 'Croissant Sweater', size: 20.8, bold: false, y: 796.7 }, T('Sizes:', 756.6)],
    [
      { text: 'Croissant Sweater', size: 20.8, bold: false, y: 796.7 },
      { text: 'YOKE IN THE ROUND', size: 13, bold: false, y: 753 },
      T('Continue working the yoke according to Charts A and C in the round as follows:', 714.8),
      ...rnd(1, 660.7),
      T('There are 146 sts in total.', 588.7),
      T('Distribution of sts:', 552.7),
      T('Front & Back: 77 sts for each front and back.', 534.6),
      T('Sleeves: 62 sts for each sleeve.', 516.6),
      T('Raglan seam: 4 x 1 sts = 4 sts.', 498.6),
      T('Continue shaping the yoke by increasing on every rnd for the front and back.', 462.6),
      T('(Note: no increases are worked for the sleeves from this point onwards).', 444.6),
      ...extra,
    ],
  ]
  const titles = (secs) => secs.map((s) => s.title.trim())
  const lineTexts = (s) => s.lines.map((l) => (typeof l === 'string' ? l : l.text))
  it('« Work as follows: » reste dans la section, les rangs qui suivent aussi', () => {
    const secs = segmentSections(page([T('Work as follows:', 408.6), ...rnd(5, 390.6)]))
    expect(titles(secs).some((t) => /^YOKE IN THE ROUND/.test(t))).toBe(true) // anti-test-vide
    expect(titles(secs).some((t) => /work as follows|distribution/i.test(t))).toBe(false)
    const yoke = secs.find((s) => /^YOKE IN THE ROUND/.test(s.title.trim()))
    const texts = lineTexts(yoke)
    expect(texts).toContain('Work as follows:')
    expect(texts).toContain('Distribution of sts:')
    expect(texts.some((t) => t.startsWith('Rnd 5:'))).toBe(true)
  })
  it('« Begin working the lower body as follows: » reste dans la section', () => {
    const secs = segmentSections(page([T('Begin working the lower body as follows:', 408.6), ...rnd(1, 390.6)]))
    expect(titles(secs).some((t) => /begin working/i.test(t))).toBe(false)
    const yoke = secs.find((s) => /^YOKE IN THE ROUND/.test(s.title.trim()))
    expect(lineTexts(yoke)).toContain('Begin working the lower body as follows:')
  })
  it('EXPLANATION_COLON_RE : liste fermée', () => {
    for (const t of ['Work as follows:', 'Begin working the lower body as follows:', 'Distribution of sts:', 'Distribution of stitches :']) {
      expect(EXPLANATION_COLON_RE.test(t)).toBe(true)
    }
    for (const t of ['Front band:', 'Work as follows', 'Work as follows: k2', 'Sizes M and 2XL:']) {
      expect(EXPLANATION_COLON_RE.test(t)).toBe(false)
    }
  })
  it('garde-fou : « Front band: » (hors liste) garde son comportement', () => {
    const secs = segmentSections(page([T('Front band:', 408.6), ...rnd(5, 390.6)]))
    expect(titles(secs).some((t) => /^Front band/.test(t))).toBe(true)
  })
})

// Types de gants et moufles (main, pouce, doigts) : le bloc est inséré AVANT `manche` dans
// KIND_KEYWORDS. Ce tableau épingle le comportement réel, y compris les cas d'ordre.
describe('kindForTitle : gants, moufles et mitaines', () => {
  const cases = [
    // un mot fort par langue pour main
    ['Moufles', 'main'], ['Mitaines', 'main'], ['Gants', 'main'], ['Mittens', 'main'],
    ['Fingerless gloves', 'main'], ['Fäustlinge', 'main'], ['Handschuhe', 'main'],
    ['Manoplas', 'main'], ['Guantes', 'main'], ['Guanti', 'main'], ['Wanten', 'main'],
    ['Handschoenen', 'main'], ['Vanter', 'main'], ['Votter', 'main'], ['Vantar', 'main'],
    ['Lapaset', 'main'], ['Rękawiczki', 'main'], ['Lewa rękawiczka', 'main'],
    // titre ENTIER « main »
    ['Main', 'main'], ['Hand', 'main'], ['Mano', 'main'], ['La paume', 'main'],
    // pouce
    ['Pouce', 'pouce'], ['Thumb', 'pouce'], ['Daumen', 'pouce'], ['Pulgar', 'pouce'],
    ['Tommel', 'pouce'], ['Peukalo', 'pouce'], ['Kciuk', 'pouce'], ['Pollice', 'pouce'],
    ['Duim', 'pouce'], ['Tumme', 'pouce'],
    // doigts
    ['Doigts', 'doigts'], ['Fingers', 'doigts'], ['Finger', 'doigts'], ['Dedos', 'doigts'],
    ['Vingers', 'doigts'], ['Fingre', 'doigts'], ['Fingrar', 'doigts'], ['Sormet', 'doigts'],
    ['Zeigefinger', 'doigts'],
    // cas d'ordre : le bloc précède manche, finitions, bordure, gousset (mais suit info, diagramme)
    ['Finitions du pouce', 'pouce'], ['Thumb finishing', 'pouce'],
    ['Finitions des moufles', 'main'], ['Gousset du pouce', 'pouce'],
    ['Diagramme Pouce Gauche', 'diagramme'], ['Thumb tip', 'info'],
    // négatifs
    ['Main Body', 'corps'], ['Main Color', null], ['4 pouces', null],
    ['Pouce 4 pouces de large', 'pouce'], ['élégant', null], ['Foxglove', null],
    ['gäller mitt under ärmen', null],
    // non-régression : chaussette, manche, membre, jambe
    ['Talon', 'talon'], ['Pied', 'pied'], ['Pointe', 'pointe'], ['Gousset', 'gousset'],
    ['Gousset du pied', 'gousset'], ['Manches', 'manche'], ['Sleeves', 'manche'],
    ['Jambe', 'membre'], ['Tige', 'jambe'], ['Poignet', 'bordure'], ['Finitions', 'finitions'],
  ]
  it.each(cases)('« %s » -> %s', (title, kind) => {
    expect(kindForTitle(title)).toBe(kind)
  })
})

describe('isSpacedTitle : étiquette de taille en lettres, en tête de page', () => {
  // Protège : « Only sizes S & XL: » (aucun chiffre, 5 mots) ouvre une section en tête de page ;
  // une prose ou une étiquette sans code de taille en majuscules reste une note. Valeurs mesurées
  // sur le rejeu réel d'un patron à 9 tailles (gap null, modalGap 15, ligne suivante = un rang).
  const RANG = L('Row 1 (RS): K1, M1L, k to last st, M1R, k1.')
  const tete = (texte) => isSpacedTitle(L(texte), null, 15, RANG, 15)
  it('promeut une étiquette « Only sizes … : » en lettres de taille', () => {
    expect(tete('Only sizes S & XL:')).toBe(true)
    expect(tete('Only sizes XS, M, XL & 4XL:')).toBe(true)
  })
  it('ne promeut pas une phrase sans code de taille', () => {
    expect(tete('Only sizes for the hat are approximate:')).toBe(false)
    expect(tete('Work these rows only in the round:')).toBe(false)
  })
  it('respecte la casse des codes : des codes en minuscules ne signent pas une taille', () => {
    // « O » majuscule pour passer la garde de première lettre : seule la casse des codes décide.
    expect(tete('Only sizes s & xl:')).toBe(false)
  })
  it('couvre le français et l\'allemand (mêmes codes de taille)', () => {
    expect(tete('Tailles S, M, L et XL :')).toBe(true)
    expect(tete('Nur Größen S & XL:')).toBe(true)
  })
  it('ne promeut pas une phrase française ou allemande sans code de taille', () => {
    expect(tete('Tailles pour le bonnet : approximatives :')).toBe(false)
    expect(tete('Nur Größen für die Mütze sind ungefähr:')).toBe(false)
  })
})

describe('kindForTitle : gabarit Schachenmayr/REGIA (cas réel R0398, 2026-12-20)', () => {
  // « POINTS » nu -> techniques (bloc référence) ; « RÉALISATION » -> corps (sérialisé
  // {body}). Ancres ^…$ : les titres composés ne doivent PAS être capturés.
  const cases = [
    ['POINTS', 'techniques'], ['POINTS :', 'techniques'], ['Points', 'techniques'], ['POINT', 'techniques'],
    ['RÉALISATION', 'corps'], ['Réalisation :', 'corps'], ['REALISATION', 'corps'],
    // négatifs (non-régression de l'ancrage)
    ['Points de suture', null], ['Point de parement', null], ['Réalisation des finitions', 'finitions'],
  ]
  it.each(cases)('« %s » -> %s', (title, kind) => {
    expect(kindForTitle(title)).toBe(kind)
  })
})

// Cas réel (23/12/2026) : phrases de conseil et étiquettes de schéma promues en sections.
// Textes inventés, structure et tailles de police du PDF réel (corps 9 pt, interligne 12).
describe('segmentSections : une phrase ou une étiquette de schéma n’est pas un titre', () => {
  // [texte, blanc au-dessus, options] ; « a  |  b » = deux morceaux éloignés sur la même rangée
  const page = (rows) => {
    let y = 800
    return rows.map(([raw, gap = 12, o = {}]) => {
      y -= gap
      const cells = raw.split('  |  ')
      const parts = cells.flatMap((t, i) => (i ? [{ x: null, text: ' ' }] : []).concat({ x: 40 + i * 300, text: t }))
      return { text: cells.join(' '), size: 9, bold: false, y, parts, ...o }
    })
  }
  const prose = (n) => Array.from({ length: n }, (_, i) => [`Continue in the established manner over all stitches, part ${i}`])
  const H = { size: 14 }
  const body = (...rows) => page([['Back panel:', 12, H], ...prose(6), ...rows, ...prose(3)])
  // Page 2 : sur la page de garde, une mini-section est rétrogradée et masquerait le résultat.
  const cover = page([['This cosy jumper is worked from the top down.']])
  const cut = (rows) => segmentSections([cover, rows]).filter((sec) => sec.page > 0)
  const titles = (secs) => secs.map((s) => s.title)
  const textOf = (sec) => sec.lines.map((l) => l.text)

  it('un conseil coupé par la colonne (« For the long sleeves, I recommend 1 ») n’ouvre pas de fausse manche', () => {
    const secs = cut(body(['For the long sleeves, I recommend 1', 24], ['(1) 1 (1) 1 more ball(s) of colour A']))
    expect(titles(secs)).toEqual(['Back panel'])
    expect(secs.some((s) => s.kind === 'manche')).toBe(false)
    expect(textOf(secs[0])).toContain('For the long sleeves, I recommend 1')
  })
  it('de bout en bout : aucune section manche ni ×2, et le conseil reste lisible', () => {
    const rows = body(['For the long sleeves, I recommend 1', 24], ['(1) 1 (1) 1 more ball(s) of colour A'])
    const { reader } = buildReaderFromPages([cover, rows], { fileName: 'jumper.pdf' })
    expect(reader.sections.filter((s) => s.kind === 'manche' || s.copies > 1)).toEqual([])
    expect(JSON.stringify(reader)).toContain('For the long sleeves, I recommend 1')
  })
  it('même en gras, le conseil n’est pas un titre', () => {
    const secs = cut(body(['For the long sleeves, I recommend 1', 24, { bold: true }]))
    expect(titles(secs)).toEqual(['Back panel'])
  })
  it.each([
    'Pour la manche longue, je conseille 2',
    'Für lange Ärmel, empfehle ich 2 Knäuel',
    'Para la manga larga, recomendamos 2',
    'Once joined together, you will have:',
  ])('phrase de conseil, autres langues : « %s »', (t) => {
    expect(titles(cut(body([t, 24])))).toEqual(['Back panel'])
  })
  it('une phrase sans sujet, coupée au milieu d’une série de tailles, n’est pas un titre', () => {
    const secs = cut(body(['Pour la manche version 3 ajouter 1', 24], ['(1) 1 (1) 2 pelotes']))
    expect(titles(secs)).toEqual(['Back panel'])
  })
  it('garde-fou : les vrais titres à virgule ou longs restent des titres', () => {
    for (const t of [
      'Manche droite, vue sur l’endroit', 'Devant, du côté droit du col', 'Rückenteil, linke Schulter und Kragen',
      'Delantero y espalda, parte inferior', 'Sleeve version 3, with an extra cable', 'Manche longue taille 1',
    ]) {
      expect(titles(cut(body([t, 24])))).toEqual(['Back panel', t])
    }
  })

  it.each([
    'Nordlys, Alba (100 meters/50 grams)', 'Laine Douce 220® (50 g / 175 m)', 'Lana Fina (125 metros/50 gramos)',
  ])('une ligne de tableau de fils n’est pas un titre : « %s »', (t) => {
    expect(titles(cut(body([t, 24])))).toEqual(['Back panel'])
  })
  it('un nom de fil coupé par la colonne n’est pas un titre non plus', () => {
    expect(titles(cut(body(['NORDLYS FIBERS, Pure', 24], ['Wool (120 meters/50 grams)'])))).toEqual(['Back panel'])
  })
  it('garde-fou : « Stocking body (5 inc/14 rows) » et « FIL » suivi d’un fil restent des titres', () => {
    expect(titles(cut(body(['Stocking body (5 inc/14 rows)', 24])))).toContain('Stocking body (5 inc/14 rows)')
    expect(titles(cut(body(['FIL', 24], ['Alba (100 m/50 g)'])))).toContain('FIL')
  })

  it('les étiquettes des deux bords d’un schéma ne font pas une section', () => {
    for (const t of ['Left side  |  Right side', 'Côté gauche  |  Côté droit', 'Linke Seite  |  Rechte Seite']) {
      expect(titles(cut(body([t, 50])))).toEqual(['Back panel'])
    }
  })
  it('garde-fou : « Right side » SEUL reste un titre (côté droit d’une encolure)', () => {
    expect(titles(cut(body(['Right side', 24])))).toEqual(['Back panel', 'Right side'])
  })
  it('deux pièces déjà titrées, citées côte à côte sous un dessin, ne font pas une section', () => {
    const rows = page([
      ['Back panel:', 12, H], ...prose(3), ['Left front panel:', 24, H], ...prose(3), ['Right front panel:', 24, H], ...prose(6),
      ['Left front panel  |  Right front panel', 30], ...prose(3),
    ])
    expect(titles(cut(rows))).toEqual(['Back panel', 'Left front panel', 'Right front panel'])
  })
  it('des repères isolés (« C    A ») ne sont pas un titre, un titre interlettré le reste', () => {
    expect(titles(cut(body(['C  |  A', 24, { size: 10 }])))).toEqual(['Back panel'])
    expect(titles(cut(body(['T E E', 24, { size: 14 }])))).toContain('T E E')
  })
  it('la clé d’un schéma (« C - Edge ») n’est un titre que sans clé voisine', () => {
    const key = ['C - Edge', 24, { size: 10 }]
    expect(titles(cut(body(['B - cast-on edge; the stitches you cast on for the back', 24], key)))).toEqual(['Back panel'])
    expect(titles(cut(body(key)))).toEqual(['Back panel', 'C - Edge'])
  })
  it('une étiquette bien plus petite que le corps n’est pas un titre, à 0,71 fois le corps elle le reste', () => {
    expect(titles(cut(body(['Begin here', 40, { size: 6 }])))).toEqual(['Back panel'])
    expect(titles(cut(body(['Needles', 40, { size: 6.43 }])))).toEqual(['Back panel', 'Needles'])
  })
  it('une phrase d’annonce sur deux lignes en gros n’est pas un titre et garde ses deux moitiés', () => {
    const secs = cut(body(['The piece will now', 40, { size: 12 }], ['look like this:', 14, { size: 12 }]))
    expect(titles(secs)).toEqual(['Back panel'])
    expect(textOf(secs[0])).toEqual(expect.arrayContaining(['The piece will now', 'look like this:']))
  })
  it('garde-fou : une rubrique sur deux lignes (« Aiguilles circulaires / et à double pointe: ») ouvre toujours sa section', () => {
    const secs = cut(body(['Circulaires et aiguilles à', 40, { size: 12 }], ['doubles pointes:', 14, { size: 12 }]))
    expect(secs.some((s) => s.ref === 'aiguilles')).toBe(true)
  })

  it('un sous-titre qui cite la section ouverte y reste (« Shoulder shaping on the back panel »)', () => {
    const secs = cut(body(['Shoulder shaping on the back panel:', 24], ['Drawing of the back panel:', 24, { size: 12 }]))
    expect(titles(secs)).toEqual(['Back panel'])
  })
  it('garde-fou : une pièce qui porte le nom de la section, ou un titre d’un seul mot, garde sa section', () => {
    const two = page([['Cache oreille', 12, H], ...prose(6), ['Premier cache oreille', 24], ...prose(3)])
    expect(titles(cut(two))).toEqual(['Cache oreille', 'Premier cache oreille'])
    const one = page([['Body:', 12, H], ...prose(6), ['Ribbing on the body:', 24], ...prose(3)])
    expect(titles(cut(one))).toEqual(['Body', 'Ribbing on the body'])
  })

  it('une ligne refusée comme titre ferme la section de service ouverte : rien ne se perd', () => {
    // « Support » est écartée du patron : la ligne refusée et le tricot qui la suit y disparaissaient.
    const rows = page([
      ['Back panel:', 12, H], ...prose(6), ['Support', 36, H], ['Write to our team for any question.'],
      ['For the long sleeves, I recommend 1', 24], ['Knit 12 stitches, turn the work and purl back.'], ...prose(3),
    ])
    const { reader } = buildReaderFromPages([cover, rows], { fileName: 'jumper.pdf' })
    const text = JSON.stringify(reader)
    expect(text).toContain('For the long sleeves, I recommend 1')
    expect(text).toContain('Knit 12 stitches, turn the work and purl back.')
    expect(text).not.toContain('Write to our team')
    expect(reader.sections.filter((s) => s.kind === 'manche' || s.copies > 1)).toEqual([])
  })
  it.each([
    ['Sleeves', 'work back and forth in stockinette as follows:', true],
    ['Dos', 'se tricote en rangs aller et retour comme suit:', true],
    ['Ärmel', 'in Runden glatt rechts stricken wie folgt:', true],
    ['SLEEVES', 'work back and forth in stockinette as follows:', false],
  ])('garde-fou : la pièce « %s » suivie de sa consigne d’annonce garde sa section', (t, next, bold) => {
    expect(titles(cut(body([t, 24, { bold }], [next])))).toEqual(['Back panel', t])
  })
  it('garde-fou : une ligne grasse suivie d’une annonce maigre reste un titre', () => {
    expect(titles(cut(body(['Corner detail', 24, { bold: true }], ['worked back and forth as follows:']))))
      .toEqual(['Back panel', 'Corner detail'])
  })
  it('garde-fou : une pièce suivie de sa consigne de même graisse reste un titre', () => {
    expect(titles(cut(body(['Sleeves', 24, { size: 12 }], ['work back and forth as follows:', 14, { size: 12 }])))[1])
      .toBe('Sleeves')
  })
  it('garde-fou : des pièces repérées par une lettre (« A - Front ») gardent leurs sections', () => {
    const rows = body(['A - Front', 24], ...prose(6), ['B - Sleeves', 24], ...prose(6), ['C - Neckband', 24], ...prose(6))
    expect(titles(cut(rows))).toEqual(['Back panel', 'A - Front', 'B - Sleeves', 'C - Neckband'])
  })
  it('garde-fou : une rubrique qui porte son fil sur la même ligne (« Materials: Alba (…) ») reste un titre', () => {
    const secs = cut(body(['Materials: Alba (50 g / 175 m)', 24, { bold: true }]))
    expect(secs.map((s) => s.ref)).toContain('materiel')
  })
})

// Tâche 5 (Salty Days, 25/12) : « After completing Chart B, work as follows » est une partie de rangs. Le mot
// « Chart » y est cité en passant, il ne doit pas typer la partie en diagramme.
describe('kindForTitle : un mot « chart » cité en passant ne type pas la partie en diagramme', () => {
  it.each([
    'After completing Chart B, work as follows',
    'After completing Chart C, work as follows',
    'Once Chart A is complete, continue as follows:',
    'Après le diagramme B, tricoter comme suit',
    'Nach Diagramm B wie folgt',
  ])('« %s » n’est pas un diagramme', (title) => {
    expect(kindForTitle(title)).not.toBe('diagramme')
  })

  it.each([
    'Chart A', 'CHART B size XS', 'Chart A (worked flat), size XS', 'Chart C (worked in the round)',
    'Diagramme A', 'Diagrams', 'Esquema', 'Chart key', 'Continuer avec Diagramme 3', 'Voir le diagramme ici',
    'Strickdiagramm A', 'Tricoter selon le diagramme B',
  ])('garde-fou : le titre « %s » reste un diagramme', (title) => {
    expect(kindForTitle(title)).toBe('diagramme')
  })

  it('bout en bout : la partie de rangs qui cite « Chart B » garde son titre et son contenu, sans type diagramme', () => {
    const L2 = (text, y, o = {}) => ({ text, size: 9.49, bold: false, y, parts: [{ x: 58, text }], ...o })
    const rows = [L2('SECTION 6:', 760, { size: 10.49 })]
    let y = 729
    for (let i = 1; i <= 6; i++) { rows.push(L2(`Rnd ${i}: Knit around, place marker.`, y)); y -= 15 }
    y -= 16
    rows.push(L2('After completing Chart B, work as follows:', y))
    y -= 31
    for (let i = 1; i <= 5; i++) { rows.push(L2(`Rnd ${i}: Purl around.`, y)); y -= 15 }
    const secs = segmentSections([[L2('Sample Pullover', 800, { size: 20 })], rows])
    const cited = secs.find((s) => s.title === 'After completing Chart B, work as follows')
    expect(cited).toBeTruthy()
    expect(cited.lines).toHaveLength(5)
    expect(cited.kind).not.toBe('diagramme')
  })
})

// Tâche 5 (Salty Days, 25/12) : la légende d'un dessin (« 2 X 2 RIB STITCH », tout en capitales, au corps du texte)
// est posée dans une colonne à droite, au-dessus du dessin ; le texte reprend 200 pt plus bas. Elle n'est pas un titre.
describe('segmentSections : légende d’un dessin posée à droite du texte', () => {
  const T2 = (text, y, o = {}) => {
    const { x = 49.1, ...rest } = o
    return { text, size: 9.49, bold: false, y, parts: [{ x, text }], ...rest }
  }
  const build = (caption) => [[T2('Sample Pullover', 802, { size: 20.8, x: 201 })],
    [
      T2('Sample Pullover', 802, { size: 20.8, x: 201 }),
      T2('MEASUREMENTS:', 770),
      T2('a. Bust circumference: 100 (112, 123, 135, 147) cm.', 755),
      T2('b. Length from underarm to hem: 37 (37, 37, 39, 39) cm.', 740),
      caption,
      T2('Choose a size that is 10-15 cm bigger than your bust circumference for a roomy look.', 350),
      T2('Tip! If you are between two sizes, choose the bigger size.', 335),
      T2('GAUGE:', 305),
      T2('17 sts x 24 rows = 10 cm in rib on 5 mm needles.', 290),
    ]]
  const titles = (pages) => segmentSections(pages).map((s) => s.title)

  it('la légende décalée à droite, suivie d’un grand blanc, ouvre aucune section : le texte reste dans le bloc', () => {
    const pages = build(T2('2 X 2 RIB STITCH', 552, { x: 407 }))
    expect(titles(pages)).not.toContain('2 X 2 RIB STITCH')
    const meas = segmentSections(pages).find((s) => s.title === 'MEASUREMENTS')
    expect(meas.lines.map((l) => l.text)).toContain('2 X 2 RIB STITCH')
    expect(meas.lines.map((l) => l.text)).toContain('Tip! If you are between two sizes, choose the bigger size.')
  })

  it('garde-fou : la même ligne calée sur la marge reste un titre', () => {
    expect(titles(build(T2('2 X 2 RIB STITCH', 552)))).toContain('2 X 2 RIB STITCH')
  })

  it('garde-fou : décalée à droite mais suivie du texte à l’interligne normal, elle reste un titre', () => {
    const pages = build(T2('2 X 2 RIB STITCH', 552, { x: 407 }))
    pages[1][5] = T2('Choose a size that is 10-15 cm bigger than your bust circumference for a roomy look.', 537)
    expect(titles(pages)).toContain('2 X 2 RIB STITCH')
  })

  it.each(['RIB STITCH', 'GRILLE', 'GRILLE POINT DE BASE', 'PATTERN BY LOTTE STONE'])('garde-fou : « %s », décalée à droite avec un grand blanc, reste un titre', (txt) => {
    expect(titles(build(T2(txt, 552, { x: 407 })))).toContain(txt)
  })

  it('garde-fou : décalée à droite mais en gras, elle reste un titre', () => {
    expect(titles(build(T2('2 X 2 RIB STITCH', 552, { x: 407, bold: true })))).toContain('2 X 2 RIB STITCH')
  })
})
