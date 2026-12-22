import { describe, it, expect } from 'vitest'
import { copiesOf, copyModeOf, sockPairSections, copyView, activeCopyOf, withCopyView, laggingCopy, counterCopy, copyStepId, parseCopyStepId, MAX_COPIES, applyPairedDefaults, copiesSummary, isGlovePattern, copyRunSections } from '../../src/utils/section-copies'

describe('copiesOf', () => {
  it('borne 1..99 et retombe sur 1 pour toute valeur invalide ou un type non répétable', () => {
    expect(MAX_COPIES).toBe(99)
    expect(copiesOf({ kind: 'manche', copies: 2 })).toBe(2)
    expect(copiesOf({ kind: 'manche', copies: 99 })).toBe(99)
    expect(copiesOf({ kind: 'manche', copies: 150 })).toBe(MAX_COPIES)
    for (const v of [0, -3, 'abc', null, undefined, 1.9]) expect(copiesOf({ kind: 'manche', copies: v })).toBe(1)
    expect(copiesOf({ kind: 'corps', copies: 4 })).toBe(1)
    expect(copiesOf({ kind: 'manche' })).toBe(1)
  })
})

describe('copyModeOf', () => {
  it('simultané seulement si le projet le choisit et que la section est une chaussette à 2', () => {
    expect(copyModeOf({ kind: 'talon', copies: 2 }, 'simultaneous')).toBe('simultaneous')
    expect(copyModeOf({ kind: 'talon', copies: 3 }, 'simultaneous')).toBe('sequential')
    expect(copyModeOf({ kind: 'manche', copies: 2 }, 'simultaneous')).toBe('sequential')
    expect(copyModeOf({ kind: 'talon', copies: 2 })).toBe('sequential')
    expect(copyModeOf({ kind: 'talon', copies: 2 }, 'together')).toBe('sequential')
  })
  it("le mode posé sur la section n'est plus lu", () => {
    expect(copyModeOf({ kind: 'talon', copies: 2, copyMode: 'simultaneous' })).toBe('sequential')
  })
})

describe('copiesSummary', () => {
  it('nombre et technique du projet ; null à 1 exemplaire', () => {
    expect(copiesSummary({ kind: 'manche', copies: 3 }, 'simultaneous')).toEqual({ n: 3, together: false })
    expect(copiesSummary({ kind: 'talon', copies: 2 }, 'simultaneous')).toEqual({ n: 2, together: true })
    expect(copiesSummary({ kind: 'talon', copies: 2 })).toEqual({ n: 2, together: false })
    expect(copiesSummary({ kind: 'talon', copies: 1 })).toBeNull()
    expect(copiesSummary({ kind: 'corps', copies: 4 })).toBeNull()
  })
})

describe('sockPairSections', () => {
  it('les parties de chaussette à 2 exemplaires seulement', () => {
    const s = [{ id: 'a', kind: 'talon', copies: 2 }, { id: 'b', kind: 'pied', copies: 3 }, { id: 'c', kind: 'manche', copies: 2 }, { id: 'd', kind: 'pointe', copies: 2 }]
    expect(sockPairSections(s).map((x) => x.id)).toEqual(['a', 'd'])
    expect(sockPairSections(undefined)).toEqual([])
  })
})

describe('copyRunSections', () => {
  const s = [
    { id: 'po', kind: 'poignet', copies: 2 }, { id: 'ma', kind: 'main', copies: 2 }, { id: 'cote', kind: 'main', copies: 1 },
    { id: 'pi', kind: 'pied', copies: 2 }, { id: 'pc', kind: 'pouce', copies: 2 }, { id: 'm3', kind: 'main', copies: 3 }, { id: 'c', kind: 'corps' },
  ]
  const ids = (sec) => copyRunSections(s, sec).map((x) => x.id)
  it('mains : toutes les parties de main au même nombre d exemplaires, dans l ordre du patron', () => {
    expect(ids(s[1])).toEqual(['po', 'ma', 'pc'])
    expect(ids(s[4])).toEqual(['po', 'ma', 'pc'])
  })
  it('groupes séparés, nombres d exemplaires non mélangés, 1 exemplaire ou sans groupe : seule', () => {
    expect(ids(s[3])).toEqual(['pi'])
    expect(ids(s[5])).toEqual(['m3'])
    expect(ids(s[2])).toEqual(['cote'])
    expect(ids(s[6])).toEqual(['c'])
  })
  it('chaussettes : comme sockPairSections', () => {
    const k = [{ id: 'a', kind: 'talon', copies: 2 }, { id: 'x', kind: 'main', copies: 2 }, { id: 'd', kind: 'pointe', copies: 2 }, { id: 'e', kind: 'pied', copies: 3 }]
    expect(copyRunSections(k, k[0]).map((x) => x.id)).toEqual(['a', 'd'])
    expect(copyRunSections(k, k[3]).map((x) => x.id)).toEqual(['e'])
  })
  it('les mains ne deviennent jamais simultanées', () => {
    expect(copyModeOf({ kind: 'main', copies: 2 }, 'simultaneous')).toBe('sequential')
    expect(sockPairSections(s).map((x) => x.id)).toEqual(['pi'])
  })
})

describe('copyView / withCopyView', () => {
  const state = { done: { 'a#0': true }, counters: {}, copyState: { 2: { done: { 'a#1': true }, counters: { 'a#2': 3 } } } }
  it("l'exemplaire 1 lit done/counters, les suivants lisent copyState", () => {
    expect(copyView(state, 1).done).toEqual({ 'a#0': true })
    expect(copyView(state, 2).done).toEqual({ 'a#1': true })
    expect(copyView(state, 3)).toEqual({ done: {}, counters: {} })
  })
  it("withCopyView remplace la vue d'un exemplaire sans toucher les autres", () => {
    const s2 = withCopyView(state, 2, { done: {}, counters: {} })
    expect(s2.copyState[2]).toEqual({ done: {}, counters: {} })
    expect(s2.done).toEqual({ 'a#0': true })
    const s1 = withCopyView(state, 1, { done: { 'a#9': true }, counters: {} })
    expect(s1.done).toEqual({ 'a#9': true })
    expect(s1.copyState[2].done).toEqual({ 'a#1': true })
  })
})

describe('activeCopyOf', () => {
  it("borne l'exemplaire actif au nombre d'exemplaires courant", () => {
    const sec = { id: 'p', kind: 'pied', copies: 2 }
    expect(activeCopyOf({ activeCopy: { p: 2 } }, sec)).toBe(2)
    expect(activeCopyOf({ activeCopy: { p: 5 } }, sec)).toBe(1)
    expect(activeCopyOf({}, sec)).toBe(1)
  })
})

describe('laggingCopy', () => {
  it("rend l'exemplaire (1-based) au moins de rangs faits, 1 en cas d'égalité", () => {
    expect(laggingCopy([3, 1])).toBe(2)
    expect(laggingCopy([2, 2])).toBe(1)
    expect(laggingCopy([5])).toBe(1)
  })
})
describe('counterCopy', () => {
  // Revue finale I2 : en simultané, « + » suit le compteur en retard et « − » défait le dernier « + ».
  it('« + » vise le compteur le plus bas (1 à égalité), « − » le plus haut (2 à égalité)', () => {
    expect(counterCopy([0, 0], 1)).toBe(1)
    expect(counterCopy([1, 0], 1)).toBe(2)
    expect(counterCopy([3, 5], 1)).toBe(1)
    expect(counterCopy([1, 1], -1)).toBe(2)
    expect(counterCopy([1, 0], -1)).toBe(1)
    expect(counterCopy([8, 0], -1)).toBe(1)
    expect(counterCopy([2, 3], -1)).toBe(2)
  })
})

const sec = (kind, title = kind) => ({ id: title, kind, title, steps: [] })

describe('applyPairedDefaults', () => {
  it('double une manche, même avec une autre section manche, mais pas une section qui nomme son côté', () => {
    expect(applyPairedDefaults([sec('manche')])[0].copies).toBe(2)
    const both = applyPairedDefaults([sec('manche', 'Manches'), sec('manche', 'Poignets des manches')])
    expect(both.every((s) => s.copies === 2)).toBe(true)
    const sides = applyPairedDefaults([sec('manche', 'Manche gauche'), sec('manche', 'Manche droite')])
    expect(sides.every((s) => s.copies === undefined)).toBe(true)
    for (const t of ['Left sleeve', 'Ärmel rechts', 'Linker Ärmel', 'Manga izquierda', 'Manga derecha', 'Patte d’Épaule Droite', 'Manches droites', 'Bras droit', 'Oreilles gauches']) {
      expect(applyPairedDefaults([sec('manche', t)])[0].copies).toBeUndefined()
    }
  })
  it('oreilles, membres et jambes hors chaussettes sont doublés aussi', () => {
    const out = applyPairedDefaults([sec('oreille', 'Oreilles'), sec('oreille', 'Intérieur des oreilles'), sec('membre', 'Bras'), sec('jambe', 'Jambes'), sec('corps')])
    expect(out.map((s) => s.copies)).toEqual([2, 2, 2, 2, undefined])
  })
  it('double les types chaussette seulement avec au moins 3 types chaussette distincts', () => {
    const sock = ['pointe', 'pied', 'talon'].map((k) => sec(k))
    expect(applyPairedDefaults(sock).every((s) => s.copies === 2)).toBe(true)
    expect(applyPairedDefaults([sec('pointe'), sec('pied')]).every((s) => s.copies === undefined)).toBe(true)
  })
  it('patron de chaussettes : la bordure devient un bord-côtes à 2, ailleurs elle reste bordure', () => {
    const sock = applyPairedDefaults([sec('bordure', 'Côtes'), sec('jambe'), sec('talon'), sec('pied')])
    expect(sock[0]).toMatchObject({ kind: 'cotes', title: 'Côtes', copies: 2 })
    const pull = applyPairedDefaults([sec('bordure', 'Côtes'), sec('corps'), sec('manche')])
    expect(pull[0].kind).toBe('bordure')
    expect(pull[0].copies).toBeUndefined()
    const fewSock = applyPairedDefaults([sec('bordure', 'Cuff'), sec('pied'), sec('pointe')])
    expect(fewSock[0].kind).toBe('bordure')
  })
  it('ne touche ni les types non appariés ni une section qui a déjà copies, et ne pose jamais copyMode', () => {
    const out = applyPairedDefaults([sec('corps'), { ...sec('oreille'), copies: 4 }])
    expect(out[0].copies).toBeUndefined()
    expect(out[1].copies).toBe(4)
    expect(out.some((s) => s.copyMode)).toBe(false)
  })
})

describe('applyPairedDefaults : gants, moufles et mitaines', () => {
  const copies = (out) => out.map((s) => s.copies)
  it('un mot fort suffit : une seule section « Mitaine » est doublée', () => {
    expect(copies(applyPairedDefaults([sec('main', 'Mitaine')]))).toEqual([2])
    expect(copies(applyPairedDefaults([sec('main', 'Mitten')]))).toEqual([2])
  })
  it('« Main » + « Pouce » (deux types distincts) sont doublés, l\'un sans l\'autre rien', () => {
    expect(copies(applyPairedDefaults([sec('main', 'Main'), sec('pouce', 'Pouce')]))).toEqual([2, 2])
    expect(copies(applyPairedDefaults([sec('main', 'Main')]))).toEqual([undefined])
    expect(copies(applyPairedDefaults([sec('pouce', 'Pouce')]))).toEqual([undefined])
    expect(copies(applyPairedDefaults([sec('main', 'Main'), sec('doigts', 'Doigts')]))).toEqual([2, 2])
  })
  it('amigurumi sans mot fort : un « Pouce » et des « Mains » non typées main ne sont pas doublés', () => {
    // « Mains » (pluriel) n'est pas typé main par l'import : un seul type de main, pas de patron de gants.
    const out = applyPairedDefaults([sec('tete', 'Tête'), sec('autre', 'Mains'), sec('pouce', 'Pouce')])
    expect(copies(out)).toEqual([undefined, undefined, undefined])
    expect(out.map((s) => s.kind)).toEqual(['tete', 'autre', 'pouce'])
  })
  it('paire écrite en entier (cas 2) : seul le tronc commun avant le premier côté est doublé', () => {
    const out = applyPairedDefaults([
      sec('bordure', 'Poignet'), sec('main', 'Main'),
      sec('main', 'Moufle gauche'), sec('pouce', 'Pouce'), sec('main', 'Moufle droite'), sec('pouce', 'Pouce droit'),
    ])
    expect(copies(out)).toEqual([2, 2, undefined, undefined, undefined, undefined])
  })
  it('un seul côté nommé (cas 3) : le commun est doublé, la section de côté non', () => {
    const out = applyPairedDefaults([sec('bordure', 'Poignets'), sec('main', 'Main'), sec('pouce', 'Pouce'), sec('main', 'Moufle gauche')])
    expect(copies(out)).toEqual([2, 2, 2, undefined])
  })
  it('un titre « les deux » n\'est pas doublé (main), mais « les deux manches » le reste', () => {
    for (const t of ['LES DEUX MITAINES DE NOUVEAU', 'Both mitts', 'AMBAS MANOPLAS NUEVAMENTE']) {
      expect(copies(applyPairedDefaults([sec('main', 'Main'), sec('main', t)]))).toEqual([2, undefined])
    }
    expect(applyPairedDefaults([sec('manche', 'Les deux manches')])[0].copies).toBe(2)
  })
  it('bordure et manche deviennent poignet (kind et copies) seulement dans un patron de gants', () => {
    const g = applyPairedDefaults([sec('bordure', 'Côtes'), sec('manche', 'Manchette'), sec('main', 'Mitaine')])
    expect(g.map((s) => s.kind)).toEqual(['poignet', 'poignet', 'main'])
    expect(copies(g)).toEqual([2, 2, 2])
    const pull = applyPairedDefaults([sec('bordure', 'Côtes'), sec('corps', 'Corps'), sec('manche', 'Manche')])
    expect(pull.map((s) => s.kind)).toEqual(['bordure', 'corps', 'manche'])
    expect(copies(pull)).toEqual([undefined, undefined, 2])
  })
  it('un gousset devient pouce dans un patron de gants, reste gousset ailleurs', () => {
    const g = applyPairedDefaults([sec('main', 'Mitaine'), sec('gousset', 'Gousset du pouce')])
    expect(g.map((s) => s.kind)).toEqual(['main', 'pouce'])
    expect(copies(g)).toEqual([2, 2])
    expect(applyPairedDefaults([sec('gousset', 'Gousset')])[0].kind).toBe('gousset')
  })
  it('patron de chaussettes et moufles : la bordure reste cotes (pas poignet)', () => {
    const out = applyPairedDefaults([sec('bordure', 'Côtes'), sec('jambe'), sec('talon'), sec('pied'), sec('main', 'Moufles')])
    expect(out[0].kind).toBe('cotes')
    expect(out[4].copies).toBe(2)
  })
  it('une section qui porte déjà copies reste intacte, sans copyMode', () => {
    const out = applyPairedDefaults([{ ...sec('main', 'Mitaine'), copies: 3 }, sec('pouce', 'Pouce')])
    expect(copies(out)).toEqual([3, 2])
    expect(out.some((s) => s.copyMode)).toBe(false)
  })
  it('manches de pull gauche/droite inchangées', () => {
    const out = applyPairedDefaults([sec('corps'), sec('manche', 'Manche gauche'), sec('manche', 'Manche droite')])
    expect(copies(out)).toEqual([undefined, undefined, undefined])
  })
  it('SIDE étendu : côtés polonais et danois non doublés', () => {
    expect(copies(applyPairedDefaults([sec('main', 'Lewa rękawiczka'), sec('main', 'Prawa rękawiczka')]))).toEqual([undefined, undefined])
    expect(applyPairedDefaults([sec('manche', 'Venstre ærme')])[0].copies).toBeUndefined()
  })
  it('ne mute pas ses entrées', () => {
    const input = [sec('bordure', 'Côtes'), sec('main', 'Mitaine')]
    const snap = JSON.stringify(input)
    applyPairedDefaults(input)
    expect(JSON.stringify(input)).toBe(snap)
  })
})

describe('applyPairedDefaults : un ensemble avec un vêtement, et le gant de toilette', () => {
  const kinds = (list) => applyPairedDefaults(list).map((s) => s.kind)
  const copies = (list) => list.map((s) => s.copies)
  it('manches, encolure ou boutonnage présents : bordure, manche et gousset gardent leur type', () => {
    for (const marker of [
      sec('manche', 'Manches'), sec('manche', 'Sleeves (1)'), sec('manche', 'Ärmel'),
      sec('encolure', 'Kraag'), sec('boutonniere', 'Buttonholes'),
    ]) {
      expect(kinds([marker, sec('bordure', 'Bordure'), sec('gousset', 'Gousset'), sec('main', 'Moufles')]))
        .toEqual([marker.kind, 'bordure', 'gousset', 'main'])
    }
  })
  it('bonnet ou pull nommé dans un titre : la bordure reste une bordure', () => {
    for (const t of ['Bonnet', 'PULL', 'Hat', 'Mütze', 'Sweater', 'Gorro']) {
      expect(kinds([sec('autre', t), sec('bordure', 'Button band'), sec('main', 'Moufles')])[1]).toBe('bordure')
    }
  })
  it('col, encolure ou boutonnage typés bordure, même sans autre signe de vêtement', () => {
    for (const t of ['Bordure du col', 'Bande de boutonnage', 'Button band', 'Neckband', 'Encolure', 'Knopfleiste']) {
      const out = applyPairedDefaults([sec('bordure', t), sec('main', 'Moufles')])
      expect([t, out[0].kind, out[0].copies]).toEqual([t, 'bordure', undefined])
    }
  })
  it('les moufles de l’ensemble restent par paire', () => {
    const out = applyPairedDefaults([sec('manche', 'Manches'), sec('bordure', 'Bordure'), sec('main', 'Moufles')])
    expect(copies(out)).toEqual([2, undefined, 2])
  })
  it('sans vêtement, « Manchette » et « Poignets-côtes » sont toujours requalifiés', () => {
    expect(kinds([sec('manche', 'CROCHETER LA MANCHETTE (1)'), sec('bordure', 'Poignets-côtes'), sec('main', 'Moufle')]))
      .toEqual(['poignet', 'poignet', 'main'])
  })
  it('un gant de toilette n’est pas un patron de gants : rien n’est requalifié ni doublé', () => {
    for (const t of ['Gant de toilette', 'Gants de toilette (1)', 'Wash mitt', 'Bath Glove', 'Manopla de baño']) {
      const input = [sec('main', t), sec('bordure', 'Bordure')]
      expect(isGlovePattern(input)).toBe(false)
      const out = applyPairedDefaults(input)
      expect(out.map((s) => s.kind)).toEqual(['main', 'bordure'])
      expect(copies(out)).toEqual([undefined, undefined])
    }
  })
})

describe('isGlovePattern', () => {
  it('critère A : un titre à mot fort, quel que soit le type de la section', () => {
    expect(isGlovePattern([sec('autre', 'Mitaines')])).toBe(true)
    expect(isGlovePattern([sec('corps', 'Bonnet'), sec('autre', 'Moufles')])).toBe(true)
  })
  it('critère B : deux types distincts parmi main, pouce, doigts ; poignet ne compte pas', () => {
    expect(isGlovePattern([sec('main', 'Main'), sec('pouce', 'Pouce')])).toBe(true)
    expect(isGlovePattern([sec('main', 'Main'), sec('main', 'Main 2')])).toBe(false)
    expect(isGlovePattern([sec('main', 'Main'), sec('poignet', 'Poignet')])).toBe(false)
    expect(isGlovePattern([sec('main', 'Mains')])).toBe(false)
    expect(isGlovePattern([])).toBe(false)
  })
  it('idempotent : le verdict ne change pas sur la sortie d\'applyPairedDefaults', () => {
    for (const input of [
      [sec('main', 'Main'), sec('gousset', 'Gousset')],
      [sec('bordure', 'Côtes'), sec('main', 'Mitaine'), sec('gousset', 'Gousset')],
      [sec('bordure', 'Côtes'), sec('manche', 'Manche'), sec('main', 'Main')],
      [sec('tete', 'Tête'), sec('main', 'Mains'), sec('pouce', 'Pouce')],
    ]) expect(isGlovePattern(applyPairedDefaults(input))).toBe(isGlovePattern(input))
  })
})

describe('copyStepId / parseCopyStepId', () => {
  it.each(['sec#3@', 'sec#3@abc', 'sec#3@0', 'sec#3@@', 'sec#3@1'])("id mal formé %s : lu comme l'exemplaire 1 sur l'id entier", (raw) => {
    expect(parseCopyStepId(raw)).toEqual({ stepId: raw, copy: 1 })
  })
  it("l'exemplaire 1 garde l'id nu, les autres portent @c, et le décodage fait l'aller-retour", () => {
    expect(copyStepId('pied#3', 1)).toBe('pied#3')
    expect(copyStepId('pied#3', 2)).toBe('pied#3@2')
    expect(parseCopyStepId('pied#3@2')).toEqual({ stepId: 'pied#3', copy: 2 })
    expect(parseCopyStepId('pied#3')).toEqual({ stepId: 'pied#3', copy: 1 })
    expect(parseCopyStepId(copyStepId('a#0', 12))).toEqual({ stepId: 'a#0', copy: 12 })
  })
  it('un suffixe illisible se lit comme l\'exemplaire 1 sur l\'id entier', () => {
    expect(parseCopyStepId('pied#3@x')).toEqual({ stepId: 'pied#3@x', copy: 1 })
    expect(parseCopyStepId(undefined)).toEqual({ stepId: undefined, copy: 1 })
  })
})
