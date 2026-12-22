import { describe, it, expect } from 'vitest'
import {
  KIND_TO_EN,
  KIND_TO_FR,
  REF_TO_EN,
  FRONTMATTER_TO_EN,
  FRONTMATTER_TO_FR,
  kindToEn,
  kindToFr,
  frontmatterKeyToEn,
  frontmatterKeyToFr,
} from '@/utils/pattern-md/dialect'
import { mdToPattern } from '@/utils/pattern-md/parse'
import { patternToMd } from '@/utils/pattern-md/serialize'

// Kinds de travail (spec section-kinds.js), hors `pelote` (défaut non balisé).
const WORK_KINDS_FR = [
  'corps', 'manche', 'encolure', 'bordure', 'accessoires',
  'tete', 'corpsrond', 'membre', 'oreille', 'museau', 'queue',
  'motif', 'dentelle', 'echantillon', 'diagramme', 'boutonniere',
  'finitions', 'autre',
  'cotes', 'pointe', 'pied', 'talon', 'jambe', 'gousset', 'repetable',
  // Un arbitrage (03/09) : rubriques de service/conseils — section consultable
  // du flux, tag `info` (distinct du bloc référence `intro` de REF_TO_EN).
  'infos',
]

describe('KIND_TO_EN / KIND_TO_FR', () => {
  it('mappe chaque kind FR vers son EN attendu', () => {
    expect(KIND_TO_EN.corps).toBe('body')
    expect(KIND_TO_EN.manche).toBe('sleeve')
    expect(KIND_TO_EN.encolure).toBe('neckline')
    expect(KIND_TO_EN.bordure).toBe('border')
    expect(KIND_TO_EN.accessoires).toBe('accessory')
    expect(KIND_TO_EN.tete).toBe('head')
    expect(KIND_TO_EN.corpsrond).toBe('round-body')
    expect(KIND_TO_EN.membre).toBe('limb')
    expect(KIND_TO_EN.oreille).toBe('ear')
    expect(KIND_TO_EN.museau).toBe('muzzle')
    expect(KIND_TO_EN.queue).toBe('tail')
    expect(KIND_TO_EN.motif).toBe('motif')
    expect(KIND_TO_EN.pointe).toBe('toe')
    expect(KIND_TO_EN.pied).toBe('foot')
    expect(KIND_TO_EN.talon).toBe('heel')
    expect(KIND_TO_EN.jambe).toBe('leg')
    expect(KIND_TO_EN.gousset).toBe('gusset')
    expect(KIND_TO_FR.gusset).toBe('gousset')
    expect(KIND_TO_EN.cotes).toBe('cuff')
    expect(KIND_TO_FR.cuff).toBe('cotes')
    expect(KIND_TO_EN.repetable).toBe('repeated')
    expect(KIND_TO_FR.repeated).toBe('repetable')
    expect(KIND_TO_EN.dentelle).toBe('lace')
    // kind de travail échantillon = tag distinct `swatch` (le bloc référence, lui,
    // reste `gauge` via REF_TO_EN) — évite la collision/perte au round-trip.
    expect(KIND_TO_EN.echantillon).toBe('swatch')
    expect(KIND_TO_FR.swatch).toBe('echantillon')
    expect(KIND_TO_EN.diagramme).toBe('chart')
    expect(KIND_TO_EN.boutonniere).toBe('buttonhole')
    expect(KIND_TO_EN.finitions).toBe('finishing')
    expect(KIND_TO_EN.autre).toBe('other')
    // Un arbitrage : tag EN `info` — distinct du `intro` de REF_TO_EN (espaces de
    // balises disjoints : kinds de section vs blocs référence), round-trip OK.
    expect(KIND_TO_EN.infos).toBe('info')
    expect(KIND_TO_FR.info).toBe('infos')
  })

  it("n'inclut pas `pelote` (défaut non balisé)", () => {
    expect(KIND_TO_EN.pelote).toBeUndefined()
    expect(KIND_TO_FR.pelote).toBeUndefined()
  })

  it('round-trip FR -> EN -> FR pour tous les kinds de travail', () => {
    for (const fr of WORK_KINDS_FR) {
      const en = KIND_TO_EN[fr]
      expect(en, `KIND_TO_EN.${fr}`).toBeTruthy()
      expect(KIND_TO_FR[en], `KIND_TO_FR.${en}`).toBe(fr)
    }
  })

  it('KIND_TO_FR est bien l\'inverse exact de KIND_TO_EN', () => {
    expect(Object.keys(KIND_TO_FR).length).toBe(Object.keys(KIND_TO_EN).length)
    for (const [fr, en] of Object.entries(KIND_TO_EN)) {
      expect(KIND_TO_FR[en]).toBe(fr)
    }
  })
})

// Gants et moufles : balises EN hand/thumb/fingers/wrist <-> clés FR figées main/pouce/doigts/poignet.
describe('gants et moufles (hand, thumb, fingers, wrist)', () => {
  const HAND = [['main', 'hand'], ['pouce', 'thumb'], ['doigts', 'fingers'], ['poignet', 'wrist']]
  const head = '---\nrowtine: 1\n---\n'

  it('aller-retour balise EN <-> clé FR, par table et par helpers', () => {
    for (const [fr, en] of HAND) {
      expect(KIND_TO_EN[fr], fr).toBe(en)
      expect(KIND_TO_FR[en], en).toBe(fr)
      expect(kindToEn(fr), fr).toBe(en)
      expect(kindToFr(en), en).toBe(fr)
    }
  })

  it('aucune balise de bloc référence ne collisionne avec les quatre balises', () => {
    const refTags = new Set(Object.values(REF_TO_EN))
    for (const [, en] of HAND) expect(refTags.has(en), en).toBe(false)
  })

  it('parse « ## Pouce {thumb x2} » : kind pouce, 2 exemplaires, aucun avertissement', () => {
    const r = mdToPattern(`${head}## Pouce {thumb x2}\n\n- 1 rang\n`)
    expect(r.warnings).toEqual([])
    expect(r.pattern.reader.sections[0]).toMatchObject({ kind: 'pouce', title: 'Pouce', copies: 2 })
  })

  it('parse chacune des quatre balises sans avertissement', () => {
    for (const [fr, en] of HAND) {
      const r = mdToPattern(`${head}## Titre {${en} x2}\n\n- 1 rang\n`)
      expect(r.warnings, en).toEqual([])
      expect(r.pattern.reader.sections[0], en).toMatchObject({ kind: fr, copies: 2 })
    }
  })

  it('sérialise une section kind main, 2 exemplaires, en « {hand x2} »', () => {
    const pattern = { meta: {}, reader: { sections: [{ id: 'm', kind: 'main', copies: 2, title: 'Main', steps: [{ t: 'a' }] }] } }
    expect(patternToMd(pattern).md).toContain('## Main {hand x2}\n')
  })

  it('aller-retour complet : {hand x2} {thumb x2} {fingers x2} {wrist x2} se relisent à l\'identique', () => {
    const secs = HAND.map(([fr], i) => ({ id: `s${i}`, kind: fr, copies: 2, title: `T${i}`, steps: [{ t: 'a' }] }))
    const { md } = patternToMd({ meta: {}, reader: { sections: secs } })
    for (const [, en] of HAND) expect(md).toContain(`{${en} x2}`)
    const back = mdToPattern(md)
    expect(back.warnings).toEqual([])
    expect(back.pattern.reader.sections.map((s) => [s.kind, s.copies])).toEqual(HAND.map(([fr]) => [fr, 2]))
  })
})

describe('kindToEn / kindToFr (helpers tolérants)', () => {
  it('traduit un kind connu', () => {
    expect(kindToEn('corps')).toBe('body')
    expect(kindToFr('body')).toBe('corps')
  })

  it('round-trip sur tous les kinds de travail via les helpers', () => {
    for (const fr of WORK_KINDS_FR) {
      const en = kindToEn(fr)
      expect(kindToFr(en)).toBe(fr)
    }
  })

  it('tolère un kind inconnu : renvoie tel quel', () => {
    expect(kindToFr('inconnu')).toBe('inconnu')
    expect(kindToEn('inconnu')).toBe('inconnu')
  })

  it('tolère `pelote` (non traduit, ni FR->EN ni EN->FR)', () => {
    expect(kindToEn('pelote')).toBe('pelote')
    expect(kindToFr('pelote')).toBe('pelote')
  })
})

describe('REF_TO_EN (blocs référence)', () => {
  it('mappe les clés internes attendues', () => {
    expect(REF_TO_EN.echantillon).toBe('gauge')
    expect(REF_TO_EN.fil).toBe('yarn')
    expect(REF_TO_EN.aiguilles).toBe('needles')
    expect(REF_TO_EN.materiel).toBe('materials')
    expect(REF_TO_EN.techniques).toBe('techniques')
    expect(REF_TO_EN.abbr).toBe('abbreviations')
    expect(REF_TO_EN.conseils).toBe('tips')
    expect(REF_TO_EN.mesures).toBe('measurements')
    expect(REF_TO_EN.tailles).toBe('measurements')
    expect(REF_TO_EN.galerie).toBe('gallery')
    expect(REF_TO_EN.info).toBe('intro')
  })
})

describe('FRONTMATTER_TO_EN / FRONTMATTER_TO_FR', () => {
  it('mappe chaque clé front-matter FR vers son EN attendu', () => {
    expect(FRONTMATTER_TO_EN.titre).toBe('title')
    expect(FRONTMATTER_TO_EN.auteur).toBe('author')
    expect(FRONTMATTER_TO_EN.lien).toBe('link')
    expect(FRONTMATTER_TO_EN.tailles).toBe('sizes')
    expect(FRONTMATTER_TO_EN['sous-tailles']).toBe('subsizes')
    expect(FRONTMATTER_TO_EN.aisance).toBe('ease')
  })

  it("n'inclut pas `rowtine` (clé technique inchangée)", () => {
    expect(FRONTMATTER_TO_EN.rowtine).toBeUndefined()
    expect(FRONTMATTER_TO_FR.rowtine).toBeUndefined()
  })

  it('round-trip FR -> EN -> FR pour toutes les clés front-matter', () => {
    for (const fr of Object.keys(FRONTMATTER_TO_EN)) {
      const en = FRONTMATTER_TO_EN[fr]
      expect(FRONTMATTER_TO_FR[en]).toBe(fr)
    }
  })

  it('helpers frontmatterKeyToEn / frontmatterKeyToFr : round-trip', () => {
    for (const fr of Object.keys(FRONTMATTER_TO_EN)) {
      const en = frontmatterKeyToEn(fr)
      expect(frontmatterKeyToFr(en)).toBe(fr)
    }
  })

  it('tolère une clé inconnue : renvoie telle quelle', () => {
    expect(frontmatterKeyToEn('inconnue')).toBe('inconnue')
    expect(frontmatterKeyToFr('unknown')).toBe('unknown')
  })

  it('tolère `rowtine` (inchangée par les helpers)', () => {
    expect(frontmatterKeyToEn('rowtine')).toBe('rowtine')
    expect(frontmatterKeyToFr('rowtine')).toBe('rowtine')
  })
})
