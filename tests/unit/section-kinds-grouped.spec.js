import { describe, it, expect } from 'vitest'
import { createI18n } from 'vue-i18n'
import { groupedSectionKinds } from '@/utils/section-kinds'
import fr from '@/i18n/fr.json'
import en from '@/i18n/en.json'
import de from '@/i18n/de.json'
import es from '@/i18n/es.json'

const labelsFor = (msgs) => ({ kinds: msgs.reader.kind, families: msgs.reader.family })
// Le menu de l'éditeur exclut diagramme et echantillon (doublons de la barre).
const EXCLUDE = ['diagramme', 'echantillon']
const groupsFr = () => groupedSectionKinds(labelsFor(fr), 'fr', { exclude: EXCLUDE })

describe('groupedSectionKinds', () => {
  it('range « Générique » et « Générique répétable » dans Général, par ordre alphabétique', () => {
    const gen = groupsFr().find((g) => g.family === 'transversal').items
    expect(gen.map((i) => i.value)).toEqual(['autre', 'finitions', 'pelote', 'repetable', 'infos'])
    expect(gen.find((i) => i.value === 'repetable').label).toBe('Générique répétable')
  })

  it('groupe par famille, dans l\'ordre de SECTION_FAMILIES, sans groupe sans titre', () => {
    expect(groupsFr().map((g) => g.family))
      .toEqual(['vetement', 'accessoire', 'chaussette', 'gant', 'amigurumi', 'technique', 'transversal'])
  })

  it('corps et bordure apparaissent aussi dans la famille accessoire', () => {
    const acc = groupsFr().find((g) => g.family === 'accessoire').items.map((i) => i.value)
    expect(acc).toEqual(expect.arrayContaining(['corps', 'bordure', 'fond', 'rabat', 'poignee', 'bandouliere', 'anse', 'doublure', 'poche']))
  })

  it('trie sur le libellé TRADUIT : l\'ordre s\'inverse entre FR et EN', () => {
    const vetFr = groupedSectionKinds(labelsFor(fr), 'fr', { exclude: EXCLUDE })
      .find((g) => g.family === 'vetement').items.map((i) => i.value)
    const vetEn = groupedSectionKinds(labelsFor(en), 'en', { exclude: EXCLUDE })
      .find((g) => g.family === 'vetement').items.map((i) => i.value)
    // FR : Bordure / côtes < Corps        → bordure avant corps
    // EN : Body            < Border/ribbing → corps  avant bordure
    expect(vetFr.indexOf('bordure')).toBeLessThan(vetFr.indexOf('corps'))
    expect(vetEn.indexOf('corps')).toBeLessThan(vetEn.indexOf('bordure'))
  })

  it('exclut les kinds demandés et n\'émet pas une famille devenue vide', () => {
    const groups = groupsFr()
    const values = groups.flatMap((g) => g.items.map((i) => i.value))
    expect(values).not.toContain('diagramme')
    expect(values).not.toContain('echantillon')
    // « technique » garde boutonniere/dentelle/motif : la famille survit.
    expect(groups.find((g) => g.family === 'technique').items.map((i) => i.value))
      .toEqual(['boutonniere', 'dentelle', 'motif'])
    // Tout exclure d'une famille la fait disparaître.
    const sansTechnique = groupedSectionKinds(labelsFor(fr), 'fr', {
      exclude: [...EXCLUDE, 'boutonniere', 'dentelle', 'motif'],
    })
    expect(sansTechnique.some((g) => g.family === 'technique')).toBe(false)
  })

  it('classe correctement les accents (localeCompare, pas <)', () => {
    const ami = groupsFr().find((g) => g.family === 'amigurumi').items.map((i) => i.label)
    expect(ami).toEqual([...ami].sort((a, b) => a.localeCompare(b, 'fr')))
  })

  it('famille chaussette : six types triés par libellé traduit, en fr, en, de et es', () => {
    const KEYS = ['cotes', 'pointe', 'pied', 'talon', 'jambe', 'gousset']
    for (const [msgs, locale] of [[fr, 'fr'], [en, 'en'], [de, 'de'], [es, 'es']]) {
      const g = groupedSectionKinds(labelsFor(msgs), locale, { exclude: EXCLUDE })
        .find((x) => x.family === 'chaussette')
      expect(g, locale).toBeTruthy()
      expect(g.label, locale).toBe(msgs.reader.family.chaussette)
      expect(g.items.map((i) => i.value).sort()).toEqual([...KEYS].sort())
      const labels = g.items.map((i) => i.label)
      expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b, locale)))
      for (const i of g.items) expect(i.label, `${locale}:${i.value}`).toBe(msgs.reader.kind[i.value])
    }
  })
})

// Libellés des types gants et moufles : présents dans les 4 langues, et le titre d'exemplaire interpole {n} et {total}.
describe('libellés gants et moufles (reader.kind, reader.family, reader.copies)', () => {
  const MESSAGES = { fr, en, de, es }
  const i18n = createI18n({ legacy: false, locale: 'fr', fallbackLocale: false, messages: MESSAGES, missingWarn: false })
  const KEYS = [
    'reader.kind.main', 'reader.kind.pouce', 'reader.kind.doigts', 'reader.kind.poignet',
    'reader.family.gant', 'reader.copies.title.main', 'reader.copies.next.main',
  ]
  it('chaque clé existe, non vide, dans fr, en, de et es', () => {
    for (const locale of Object.keys(MESSAGES)) {
      for (const k of KEYS) {
        expect(i18n.global.te(k, locale), `${locale}:${k}`).toBe(true)
        expect(String(i18n.global.t(k, { n: 1, total: 2 }, { locale })).trim(), `${locale}:${k}`).not.toBe('')
      }
    }
  })
  it('reader.copies.title.main interpole {n} et {total}, dans chaque langue', () => {
    for (const locale of Object.keys(MESSAGES)) {
      const txt = i18n.global.t('reader.copies.title.main', { n: 7, total: 9 }, { locale })
      expect(txt, locale).toContain('7')
      expect(txt, locale).toContain('9')
      expect(txt, locale).not.toMatch(/[{}]/)
    }
  })
  it('les libellés des quatre types ne retombent pas sur la clé ni sur le libellé générique', () => {
    for (const locale of Object.keys(MESSAGES)) {
      for (const k of ['main', 'pouce', 'doigts', 'poignet']) {
        expect(MESSAGES[locale].reader.kind[k], `${locale}:${k}`).toBeTypeOf('string')
        expect(MESSAGES[locale].reader.kind[k], `${locale}:${k}`).not.toBe(MESSAGES[locale].reader.kind.pelote)
      }
    }
  })
})

import {
  isSockKind, isRepeatable, isPaired, canWorkSimultaneously, PAIRED_KINDS,
  HAND_KINDS, startsAtTwo, copyRunGroup, copyLabelKey, isKind, sectionKind,
} from '../../src/utils/section-kinds'

describe('types répétables', () => {
  it('les types appariés sont répétables et les autres types ne le sont pas', () => {
    for (const k of ['manche', 'membre', 'oreille', 'cotes', 'pointe', 'pied', 'talon', 'jambe', 'gousset']) {
      expect(isRepeatable(k)).toBe(true)
      expect(isPaired(k)).toBe(true)
    }
    for (const k of ['corps', 'tete', 'motif', 'pelote', 'bordure']) expect(isRepeatable(k)).toBe(false)
    expect(PAIRED_KINDS).toHaveLength(13) // 3 + 6 chaussette + 4 gants
  })
  it('les quatre types gants sont appariés, répétables et démarrent à 2 exemplaires', () => {
    for (const k of HAND_KINDS) {
      expect(isPaired(k), k).toBe(true)
      expect(isRepeatable(k), k).toBe(true)
      expect(startsAtTwo(k), k).toBe(true)
    }
  })
  it('HAND_KINDS : exactement main, pouce, doigts, poignet (clés figées)', () => {
    expect(HAND_KINDS).toEqual(['main', 'pouce', 'doigts', 'poignet'])
  })
  it('jamais « les deux en même temps » pour les mains, ni type chaussette', () => {
    for (const k of HAND_KINDS) {
      expect(canWorkSimultaneously(k, 2), k).toBe(false)
      expect(isSockKind(k), k).toBe(false)
    }
  })
  it('un type de main est un type connu, pas un repli sur pelote', () => {
    for (const k of HAND_KINDS) {
      expect(isKind(k), k).toBe(true)
      expect(sectionKind({ kind: k }), k).toBe(k)
    }
  })
  it('« Générique répétable » : répétable, ni apparié ni chaussette', () => {
    expect(isRepeatable('repetable')).toBe(true)
    expect(isPaired('repetable')).toBe(false)
    expect(canWorkSimultaneously('repetable', 2)).toBe(false)
  })
  it('le simultané exige un type chaussette et exactement 2 exemplaires', () => {
    expect(canWorkSimultaneously('talon', 2)).toBe(true)
    expect(canWorkSimultaneously('talon', 3)).toBe(false)
    expect(canWorkSimultaneously('manche', 2)).toBe(false)
  })
})

describe('groupes d\'enchaînement et clé de libellé d\'exemplaire', () => {
  it('copyRunGroup : chaussette, main, ou aucun groupe', () => {
    for (const k of ['cotes', 'pointe', 'pied', 'talon', 'jambe', 'gousset']) expect(copyRunGroup(k), k).toBe('chaussette')
    for (const k of HAND_KINDS) expect(copyRunGroup(k), k).toBe('main')
    for (const k of ['manche', 'membre', 'oreille', 'repetable', 'corps', 'bordure', 'inconnu', undefined]) {
      expect(copyRunGroup(k), String(k)).toBeNull()
    }
  })
  it('copyLabelKey : chaussette, main, ou generic', () => {
    expect(copyLabelKey('talon')).toBe('chaussette')
    expect(copyLabelKey('gousset')).toBe('chaussette')
    for (const k of HAND_KINDS) expect(copyLabelKey(k), k).toBe('main')
    for (const k of ['manche', 'repetable', 'oreille', 'inconnu', undefined]) expect(copyLabelKey(k), String(k)).toBe('generic')
  })
  it('chaque clé de copyLabelKey existe dans reader.copies.title et .next (4 langues)', () => {
    for (const msgs of [fr, en, de, es]) {
      for (const k of ['talon', 'main', 'manche']) {
        expect(msgs.reader.copies.title[copyLabelKey(k)], k).toBeTypeOf('string')
        expect(msgs.reader.copies.next[copyLabelKey(k)], k).toBeTypeOf('string')
      }
    }
  })
})

describe('famille gant dans le menu de l\'éditeur', () => {
  it('quatre types triés par libellé traduit, en fr, en, de et es', () => {
    for (const [msgs, locale] of [[fr, 'fr'], [en, 'en'], [de, 'de'], [es, 'es']]) {
      const g = groupedSectionKinds(labelsFor(msgs), locale, { exclude: EXCLUDE }).find((x) => x.family === 'gant')
      expect(g, locale).toBeTruthy()
      expect(g.label, locale).toBe(msgs.reader.family.gant)
      expect(g.items.map((i) => i.value).sort()).toEqual([...HAND_KINDS].sort())
      const labels = g.items.map((i) => i.label)
      expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b, locale)))
      for (const i of g.items) expect(i.label, `${locale}:${i.value}`).toBe(msgs.reader.kind[i.value])
    }
  })
  it('les types gants ne sont dans aucune autre famille', () => {
    for (const g of groupsFr()) {
      if (g.family === 'gant') continue
      for (const k of HAND_KINDS) expect(g.items.map((i) => i.value), `${g.family}:${k}`).not.toContain(k)
    }
  })
})

describe('isSockKind', () => {
  it('vrai pour les six types chaussette, faux pour les autres', () => {
    for (const k of ['cotes', 'pointe', 'pied', 'talon', 'jambe', 'gousset']) expect(isSockKind(k)).toBe(true)
    expect(canWorkSimultaneously('cotes', 2)).toBe(true)
    for (const k of ['manche', 'membre', 'oreille', 'corps']) expect(isSockKind(k)).toBe(false)
  })
})
