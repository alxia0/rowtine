import { describe, it, expect } from 'vitest'
import { keywordSectionStart } from '@/utils/pdf-import/keyword-opener'

const CTX = { gapBefore: 24.7, modalPitch: 12.36, inRefSection: false }
const TOE =
  'Toe: When using two circular needles to knit in the round, you always want to keep the same stitches on the same needle.'
const REST = ' When using two circular needles to knit in the round, you always want to keep the same stitches.'

describe('keywordSectionStart : cas qui ouvrent', () => {
  it.each([
    ['Toe', 'pointe'],
    ['Foot', 'pied'],
    ['Heel', 'talon'],
    ['Cuff', 'bordure'],
    ['Leg', 'membre'],
  ])('%s ouvre une section %s', (word, kind) => {
    expect(keywordSectionStart(`${word}:${REST}`, CTX)).toEqual({ title: word, kind })
  })

  it('garde le texte exact du Toe de la mesure', () => {
    expect(keywordSectionStart(TOE, CTX)).toEqual({ title: 'Toe', kind: 'pointe' })
  })
})

describe('keywordSectionStart : cas qui n ouvrent pas', () => {
  it('(a) pas de blanc de paragraphe (gapBefore = modalPitch)', () => {
    expect(keywordSectionStart(TOE, { ...CTX, gapBefore: 12.36 })).toBeNull()
  })

  it('(a bis) seuil exact : 1,8 x modalPitch ouvre, un cheveu en dessous non', () => {
    const t = 1.8 * 12.36
    expect(keywordSectionStart(TOE, { ...CTX, gapBefore: t })).not.toBeNull()
    expect(keywordSectionStart(TOE, { ...CTX, gapBefore: t - 0.01 })).toBeNull()
  })

  it('(b) prefixe de deux mots', () => {
    expect(
      keywordSectionStart(
        'Cuff circumference: 34 cm, measured around the widest part of the cuff when relaxed.',
        CTX,
      ),
    ).toBeNull()
  })

  it('(c) reste de ligne trop court (Body: kind corps, rejete par la limite de 50)', () => {
    expect(keywordSectionStart('Body: The Knitting Groove. (video)', CTX)).toBeNull()
  })

  it('(c bis) limite exacte : 50 caracteres ouvrent, 49 non', () => {
    expect(keywordSectionStart(`Toe: ${'x'.repeat(50)}`, CTX)).not.toBeNull()
    expect(keywordSectionStart(`Toe: ${'x'.repeat(49)}`, CTX)).toBeNull()
  })

  it('(d) kind null : Note est rejete par la condition 3 (kindForTitle nul)', () => {
    expect(
      keywordSectionStart(
        'Note: Use a stitch marker to mark the beginning of the round and keep it there.',
        CTX,
      ),
    ).toBeNull()
  })

  it('(d bis) Tip est classe info : une remarque, jamais une section (condition 3)', () => {
    expect(
      keywordSectionStart(
        'Tip: Use a stitch marker to mark the beginning of the round and keep it there.',
        CTX,
      ),
    ).toBeNull()
  })

  it('(e) kind hors travail : Gauge (echantillon) rejete par la condition 3', () => {
    expect(
      keywordSectionStart(
        'Gauge: 13 stitches and 18 rows = 2 inches in stockinette stitch.',
        CTX,
      ),
    ).toBeNull()
  })

  it('(f) deja dans une section de reference', () => {
    expect(keywordSectionStart(TOE, { ...CTX, inRefSection: true })).toBeNull()
  })

  it('(g) Cast on : kind null', () => {
    expect(
      keywordSectionStart(
        'Cast on: Hold the needle of one circular in front of the cable of the second circular.',
        CTX,
      ),
    ).toBeNull()
  })

  it('(h) deux-points en milieu de ligne', () => {
    expect(
      keywordSectionStart(
        'When you are at the toe: knit one more round before you continue with the pattern.',
        CTX,
      ),
    ).toBeNull()
  })
})

describe('keywordSectionStart : les 50 caracteres sont reels (apres les espaces)', () => {
  it('2 espaces + 49 caracteres reels : n ouvre pas', () => {
    expect(keywordSectionStart(`Toe:  ${'x'.repeat(49)}`, CTX)).toBeNull()
  })

  it('1 espace + 50 caracteres reels : ouvre', () => {
    expect(keywordSectionStart(`Toe: ${'x'.repeat(50)}`, CTX)).toEqual({ title: 'Toe', kind: 'pointe' })
  })

  it('accent : Côtes: est rejete (kindForTitle donne bordure mais hors liste fermee)', () => {
    expect(keywordSectionStart(`Côtes: ${'x'.repeat(60)}`, CTX)).toBeNull()
  })
})

describe('keywordSectionStart : liste fermee des cinq parties de chaussette', () => {
  const R60 = 'x'.repeat(60)
  it.each([
    ['Yarn', 'libelle de donnee, hors liste fermee'],
    ['Size', 'libelle de donnee, hors liste fermee'],
    ['Materials', 'rubrique de reference, hors liste fermee'],
    ['Pattern', 'intitule generique, hors liste fermee'],
    ['Body', 'corps : volontairement non couvert'],
    ['DOS', 'autre langue : volontairement non couvert'],
    ['DEVANT', 'autre langue : volontairement non couvert'],
    ['EMPIÈCEMENT', 'autre langue : volontairement non couvert'],
  ])('%s: est rejete (%s)', (word) => {
    expect(keywordSectionStart(`${word}: ${R60}`, CTX)).toBeNull()
  })

  it.each(['Toe', 'TOE', 'toe'])('%s: ouvre (casse indifferente)', (w) => {
    expect(keywordSectionStart(`${w}: ${R60}`, CTX)).toEqual({ title: w, kind: 'pointe' })
  })
})


// espaces insecables ecrites en echappements : invisibles sinon
const NBSP = '\u00A0'
const NNBSP = '\u202F'
const FR = ' Travailler en rond sur toutes les mailles en gardant le même nombre sur chaque aiguille.'
const ES = ' Tejer en redondo todos los puntos manteniendo el mismo número en cada aguja.'
const DE = ' In Runden alle Maschen stricken und auf jeder Nadel die gleiche Anzahl behalten.'

describe('keywordSectionStart : francais', () => {
  it.each([
    ['Pointe', 'pointe'],
    ['Pied', 'pied'],
    ['Talon', 'talon'],
    ['Jambe', 'jambe'],
    ['Tige', 'jambe'],
    ['Bord-côte', 'bordure'],
  ])('%s : ouvre une section %s', (w, kind) => {
    expect(keywordSectionStart(`${w} :${FR}`, CTX)).toEqual({ title: w, kind })
  })

  it('espace insecable avant les deux-points', () => {
    expect(keywordSectionStart(`Pointe${NBSP}:${FR}`, CTX)).toEqual({ title: 'Pointe', kind: 'pointe' })
  })

  it('espace fine insecable avant les deux-points', () => {
    expect(keywordSectionStart(`Pointe${NNBSP}:${FR}`, CTX)).toEqual({ title: 'Pointe', kind: 'pointe' })
  })

  it('sans espace', () => {
    expect(keywordSectionStart(`Pointe:${FR}`, CTX)).toEqual({ title: 'Pointe', kind: 'pointe' })
  })

  it("le titre ne garde jamais l'espace", () => {
    const r = keywordSectionStart(`Talon${NBSP}:${FR}`, CTX)
    expect(r.title).toBe('Talon')
    expect(r.title).toHaveLength(5)
  })

  it('deux espaces avant les deux-points : rien', () => {
    expect(keywordSectionStart(`Pointe  :${FR}`, CTX)).toBeNull()
  })

  it('ligne reelle courte (Talon)', () => {
    expect(keywordSectionStart('Talon : 9/10/9 m. 10/10/10 m. 10/10/10 m. 10/12/10 m.', CTX)).toBeNull()
  })

  it('ligne reelle courte (Jambe)', () => {
    expect(keywordSectionStart('Jambe : Monter 20 m et tricoter normalement.', CTX)).toBeNull()
  })

  it.each(['Côtes', 'Corps', 'Manches', 'Dos', 'Devant'])('%s : hors liste', (w) => {
    expect(keywordSectionStart(`${w} :${FR}`, CTX)).toBeNull()
  })

  // prouve la table fermee, pas la regex (un mot a deux traits d'union n'y serait de toute facon pas)
  it("mot à trait d'union hors table : rien", () => {
    expect(keywordSectionStart(`Bord-côte-fine :${FR}`, CTX)).toBeNull()
  })
})

describe('keywordSectionStart : espagnol', () => {
  it.each([
    ['Puntera', 'pointe'],
    ['Pie', 'pied'],
    ['Talón', 'talon'],
    ['Caña', 'jambe'],
    ['Puño', 'bordure'],
  ])('%s : ouvre une section %s', (w, kind) => {
    expect(keywordSectionStart(`${w}:${ES}`, CTX)).toEqual({ title: w, kind })
  })
})

describe('keywordSectionStart : allemand', () => {
  it.each([
    ['Spitze', 'pointe'],
    ['Fuß', 'pied'],
    ['Ferse', 'talon'],
    ['Schaft', 'jambe'],
    ['Bündchen', 'bordure'],
  ])('%s : ouvre une section %s', (w, kind) => {
    expect(keywordSectionStart(`${w}:${DE}`, CTX)).toEqual({ title: w, kind })
  })

  it('Fuss (graphie suisse) : hors liste', () => {
    expect(keywordSectionStart(`Fuss:${DE}`, CTX)).toBeNull()
  })
})

describe('keywordSectionStart : forme decomposee', () => {
  it('Talón en NFD (o + U+0301) est reconnu, le titre sort en NFC', () => {
    const r = keywordSectionStart(`Talo\u0301n:${ES}`, CTX)
    expect(r).toEqual({ title: 'Tal\u00F3n', kind: 'talon' })
  })
})

describe('keywordSectionStart : anglais inchange', () => {
  it('Leg reste membre', () => {
    expect(keywordSectionStart(`Leg:${REST}`, CTX)).toEqual({ title: 'Leg', kind: 'membre' })
  })

  it('Toe avec espace avant les deux-points ouvre aussi', () => {
    expect(keywordSectionStart(`Toe :${REST}`, CTX)).toEqual({ title: 'Toe', kind: 'pointe' })
  })
})

describe('keywordSectionStart : les seuils valent pour les nouvelles langues', () => {
  it('pas de blanc de paragraphe', () => {
    expect(keywordSectionStart(`Pointe :${FR}`, { ...CTX, gapBefore: 12.36 })).toBeNull()
  })

  it('bloc de reference', () => {
    expect(keywordSectionStart(`Pointe :${FR}`, { ...CTX, inRefSection: true })).toBeNull()
  })

  it('limite de 50 caracteres', () => {
    expect(keywordSectionStart(`Talón: ${'x'.repeat(49)}`, CTX)).toBeNull()
    expect(keywordSectionStart(`Talón: ${'x'.repeat(50)}`, CTX)).not.toBeNull()
  })
})
