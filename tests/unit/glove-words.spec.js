import { describe, it, expect } from 'vitest'
import {
  STRONG_GLOVE_RE, WEAK_HAND_TITLE_RE, THUMB_RE, FINGERS_RE,
  LEFT_RE, RIGHT_RE, SIDE_RE, BOTH_RE,
} from '../../src/utils/glove-words'

const ALL = { STRONG_GLOVE_RE, WEAK_HAND_TITLE_RE, THUMB_RE, FINGERS_RE, LEFT_RE, RIGHT_RE, SIDE_RE, BOTH_RE }

describe('glove-words : forme des motifs', () => {
  // Protège .test() répété : un drapeau g ou y garderait lastIndex d'un appel à l'autre.
  it.each(Object.entries(ALL))('%s est insensible à la casse, unicode, sans g ni y', (_n, re) => {
    expect(re.flags).toContain('i')
    expect(re.flags).toContain('u')
    expect(re.flags).not.toContain('g')
    expect(re.flags).not.toContain('y')
  })

  it('un appel répété à .test() donne toujours le même résultat', () => {
    for (let i = 0; i < 4; i++) expect(STRONG_GLOVE_RE.test('Moufle gauche')).toBe(true)
    for (let i = 0; i < 4; i++) expect(LEFT_RE.test('Moufle gauche')).toBe(true)
  })
})

describe('STRONG_GLOVE_RE : un mot fort par langue', () => {
  it.each([
    ['fr', 'Moufle gauche'], ['fr', 'MITAINES'], ['fr', 'Gants en jacquard'], ['fr', 'Les moufles'],
    ['en', 'Mittens'], ['en', 'Mitten'], ['en', 'Left mitten'], ['en', 'Mitts with Diamond Pattern'], ['en', 'Left mitt'], ['en', 'Mitt right'], ['en', 'Gloves'],
    ['de', 'Fäustlinge'], ['de', 'Daumen linker Fäustling'], ['de', 'Handschuhe'],
    ['es', 'MANOPLA DERECHA'], ['es', 'Guantes'], ['es', 'Mitones'],
    ['it', 'Guanti'], ['it', 'Muffole'], ['it', 'Manopola destra'],
    ['nl', 'Wanten'], ['nl', 'Handschoenen'],
    ['da', 'Venstre luffe'], ['da', 'VANTE'], ['da', 'Handsker'],
    ['no', 'Votter'], ['no', 'Hansker'],
    ['sv', 'Vantar'], ['sv', 'Handskar'],
    ['fi', 'VASEN KÄMMEKÄS'], ['fi', 'Lapaset'], ['fi', 'Sormikas'],
    ['pl', 'Lewa rękawiczka'], ['pl', 'Prawa rękawiczka'], ['pl', 'Mitenki'],
  ])('%s : « %s » est un mot fort', (_l, title) => {
    expect(STRONG_GLOVE_RE.test(title)).toBe(true)
  })

  it.each([
    'Del 1 (ökningar och mitten)', 'in der mitten', 'élégant', 'Gantt', 'permitted', 'submitted', 'Foxglove', 'gäller mitt under ärmen',
    'want', 'Mitt', 'Manche gauche', 'Pull torsadé', 'Capuche', 'Gantry',
  ])('« %s » n\'est PAS un mot fort', (title) => {
    expect(STRONG_GLOVE_RE.test(title)).toBe(false)
  })
})

describe('THUMB_RE', () => {
  it.each([
    ['fr', 'Pouce'], ['fr', 'Gousset du pouce'], ['en', 'Thumb'], ['en', 'Thumbs'],
    ['de', 'Daumen'], ['de', 'Daumenöffnung (rechte Hand)'], ['es', 'Pulgar'],
    ['da', 'Tommel'], ['no', 'Tommelen'], ['fi', 'Peukalo'], ['pl', 'Kciuk'],
    ['it', 'Pollice'], ['nl', 'Duim'], ['sv', 'Tumme'],
  ])('%s : « %s »', (_l, title) => {
    expect(THUMB_RE.test(title)).toBe(true)
  })

  it.each([
    // le pouce, unité de longueur : interdit derrière un chiffre
    '4 pouces', '4-pouces', '4pouces', 'Largeur 12 pouces', '4  pouce',
    'Thumbnail', 'Pouceau',
  ])('« %s » n\'est PAS le pouce de la main', (title) => {
    expect(THUMB_RE.test(title)).toBe(false)
  })
})

describe('FINGERS_RE', () => {
  it.each([
    ['fr', 'Doigts'], ['fr', 'Petit doigt'], ['fr', 'Index'], ['fr', 'Majeur'], ['fr', 'Annulaire'], ['fr', 'Auriculaire'],
    ['en', 'Fingers'], ['en', 'Finger'], ['de', 'Zeigefinger'], ['de', 'Mittelfinger'], ['de', 'Ringfinger'], ['de', 'Finger'],
    ['es', 'Dedos'], ['fi', 'Sormet'], ['pl', 'Palec'], ['pl', 'Palce'],
    ['it', 'Dita'], ['nl', 'Vingers'], ['da', 'Fingre'], ['no', 'Fingre'], ['sv', 'Fingrar'],
  ])('%s : « %s »', (_l, title) => {
    expect(FINGERS_RE.test(title)).toBe(true)
  })

  it.each(['Fingerless', 'Fingering', 'Fingerless mitts', 'Doigté', 'Indexation'])('« %s » n\'est PAS un doigt', (title) => {
    expect(FINGERS_RE.test(title)).toBe(false)
  })
})

describe('FINGERS_RE : « Vinger » n\'est pas un doigt en norvégien', () => {
  // Mesuré sur le corpus : « Vinger » = les ailes (manchot, caneton, chat de l'espace).
  it('le singulier « Vinger » est écarté, le pluriel néerlandais « Vingers » reste', () => {
    for (const title of ['Vinger', 'VINGER']) expect(FINGERS_RE.test(title), title).toBe(false)
    expect(FINGERS_RE.test('Vingers')).toBe(true)
  })
})

describe('WEAK_HAND_TITLE_RE : titre entier seulement', () => {
  it.each([
    'Main', 'La main', 'Paume', 'Corps de la main', 'Haut de la main', 'Dessus de la main', 'Dos de la main',
    'Creux de la main', 'Mise en place de la main', 'Finir la main', 'Main (1)', 'MAIN :', 'Main (2):',
    'Hand', 'Palm', 'Back of hand', 'Top of the hand', 'Handfläche', 'Handrücken',
    'Mano', 'Palma', 'Hånd', 'Dłoń',
  ])('« %s » est un titre de main', (title) => {
    expect(WEAK_HAND_TITLE_RE.test(title)).toBe(true)
  })

  it.each([
    'Main Color', 'Main Body', 'by hand', 'Handle', 'Handmade', 'Håndleds-rib',
    'Couleur principale', 'Main de ma grand-mère', 'Hand stitch', 'Maintenant',
  ])('« %s » n\'est PAS un titre de main', (title) => {
    expect(WEAK_HAND_TITLE_RE.test(title)).toBe(false)
  })
})

describe('LEFT_RE, RIGHT_RE, SIDE_RE', () => {
  it.each([
    ['fr', 'Manche gauche'], ['en', 'Left mitt'], ['de', 'Linker Fäustling'], ['de', 'links'], ['es', 'Manopla izquierda'],
    ['pl', 'Lewa rękawiczka'], ['pl', 'rękawiczka na lewą'], ['da', 'Venstre luffe'], ['no', 'Venstre vott'],
    ['sv', 'Vänster vante'], ['fi', 'VASEN KÄMMEKÄS'], ['it', 'Guanto sinistro'], ['it', 'Manopola sinistra'], ['ru', 'Левая варежка'],
  ])('LEFT_RE %s : « %s »', (_l, title) => {
    expect(LEFT_RE.test(title)).toBe(true)
    expect(SIDE_RE.test(title)).toBe(true)
    expect(RIGHT_RE.test(title)).toBe(false)
  })

  it.each([
    ['fr', 'Moufle droite'], ['fr', 'Mitaines droites'], ['en', 'Right mitt'], ['de', 'Rechter Fäustling'], ['de', 'rechts'],
    ['es', 'Manopla derecha'], ['pl', 'Prawa rękawiczka'], ['pl', 'rękawiczka na prawą'], ['da', 'Højre luffe'], ['no', 'Høyre vott'],
    ['sv', 'Höger vante'], ['fi', 'OIKEA KÄMMEKÄS'], ['it', 'Guanto destro'], ['it', 'Manopola destra'], ['ru', 'Правая варежка'],
  ])('RIGHT_RE %s : « %s »', (_l, title) => {
    expect(RIGHT_RE.test(title)).toBe(true)
    expect(SIDE_RE.test(title)).toBe(true)
    expect(LEFT_RE.test(title)).toBe(false)
  })

  // Ces quatre mots portent une lettre accentuée ou finale que \b seul ne cerne pas.
  it('mots à lettres Unicode : lewą, højre, vänster, oikea', () => {
    expect(LEFT_RE.test('lewą')).toBe(true)
    expect(RIGHT_RE.test('højre')).toBe(true)
    expect(LEFT_RE.test('vänster')).toBe(true)
    expect(RIGHT_RE.test('oikea')).toBe(true)
  })

  it('reste faux sur Copyright, Aleft et les mots voisins', () => {
    for (const t of ['Copyright', 'Aleft', 'Bright', 'Pull gauchement', 'Plain', 'Højrefødder', 'Leftover']) {
      expect(SIDE_RE.test(t)).toBe(false)
    }
  })
})

describe('BOTH_RE : le titre parle des deux mains', () => {
  it.each([
    ['fr', 'LES DEUX MITAINES DE NOUVEAU'], ['en', 'Both mitts'], ['es', 'AMBAS MANOPLAS NUEVAMENTE'], ['es', 'Los dos guantes'],
    ['de', 'Beide Fäustlinge'], ['de', 'beiden Handschuhe'], ['it', 'Entrambi i guanti'], ['it', 'Le due manopole'],
    ['nl', 'Beide wanten'], ['da', 'Begge luffer'], ['no', 'Begge votter'], ['sv', 'Båda vantarna'],
    ['fi', 'Molemmat lapaset'], ['pl', 'Obie rękawiczki'], ['ru', 'Обе варежки'], ['ru', 'Оба'],
  ])('%s : « %s »', (_l, title) => {
    expect(BOTH_RE.test(title)).toBe(true)
  })

  it.each(['Moufle gauche', 'Bothy', 'Pouce', 'Mitaine droite', 'Deuxième moufle'])('« %s » ne parle pas des deux', (title) => {
    expect(BOTH_RE.test(title)).toBe(false)
  })
})
