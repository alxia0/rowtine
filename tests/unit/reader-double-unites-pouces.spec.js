// Second jeu de valeurs en pouces : « 50 (52) 54 cm (19¾ (20½) 21¼”) ». Le lecteur l'affiche en entier,
// quelle que soit la taille choisie : aucun texte du patron n'est masqué. Valeurs inventées.
import { describe, it, expect } from 'vitest'
import { tokenizeLine, stepPlainText } from '@/utils/reader'
import { mdToPattern } from '@/utils/pattern-md/parse'
import { patternToMd } from '@/utils/pattern-md/serialize'

const LIGNE = 'Knit until 50 (52) 54 cm (19¾ (20½) 21¼”) from the edge.'
const MD = (body) => `---\nrowtine: 1\nsizes: S · M · L\ntitle: T\n---\n\n## Corps {body}\n\n- ${body}\n`
const stepOf = (md) => mdToPattern(md).pattern.reader.sections.find((s) => s.title === 'Corps').steps[0]
const shown = (body, i) => stepPlainText(stepOf(MD(body)), i)

describe('jeu de valeurs en pouces après un jeu en cm de même longueur', () => {
  it('sans taille choisie : la ligne entière est affichée', () => {
    expect(shown(LIGNE, null)).toBe(LIGNE)
  })
  it.each([[0, '50'], [1, '52'], [2, '54']])('taille %i : la valeur en cm est choisie, les pouces restent', (i, cm) => {
    expect(shown(LIGNE, i)).toBe(`Knit until ${cm} cm (19¾ (20½) 21¼”) from the edge.`)
  })
  it('pouces écrits en toutes lettres : affichés aussi', () => {
    expect(shown('Mesurer 50 (52) 54 cm (19 3/4 (20 1/2) 21 1/4 pouces)', 1)).toBe('Mesurer 52 cm (19 3/4 (20 1/2) 21 1/4 pouces)')
  })
  it('avec abréviations : les pouces restent dans le jeton de texte', () => {
    expect(tokenizeLine('K {{0}} cm (19¾ (20½) 21¼”) rows', [['1', '2', '3']], ['K'])).toEqual([
      { type: 'abbr', key: 'K', text: 'K' }, { type: 'text', text: ' ' },
      { type: 'count', values: ['1', '2', '3'] }, { type: 'text', text: ' cm (19¾ (20½) 21¼”) rows' },
    ])
  })
  it('aller-retour md -> patron -> md inchangé', () => {
    const md = patternToMd(mdToPattern(MD(LIGNE)).pattern).md
    expect(md).toContain(`- ${LIGNE}\n`)
    expect(patternToMd(mdToPattern(md).pattern).md).toBe(md)
  })
})
