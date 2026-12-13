// Banc des onze patrons multicolonnes (tools/mdlab/bench-multicol.mjs) : mesure d'ordre des mots
// et liste versionnée des patrons (chemins seulement, relatifs à la racine Patrons/ du KDrive).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ordreMots } from '../../tools/mdlab/bench-multicol.mjs'

const LAB = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'tools', 'mdlab')

describe('ordreMots : 2 × LCS des mots / (|A| + |B|)', () => {
  // Deux textes identiques ont un ordre parfait.
  it('vaut 1 sur deux textes identiques', () => {
    expect(ordreMots('a b c', 'a b c')).toBe(1)
  })

  // Mêmes mots dans l'ordre inverse : la plus longue sous-suite commune n'a qu'un mot (un simple
  // décompte des mots communs donnerait 1 et ne mesurerait pas l'ordre).
  it("vaut 2/6 sur les mêmes mots dans l'ordre inverse", () => {
    expect(ordreMots('a b c', 'c b a')).toBeCloseTo(2 / 6, 12)
  })

  // Un texte vide face à un texte non vide n'a aucun mot en commun.
  it('vaut 0 quand un des deux textes est vide', () => {
    expect(ordreMots('', 'a')).toBe(0)
  })

  // Les majuscules ne changent pas le mot.
  it('ignore la casse', () => {
    expect(ordreMots('Rang 1', 'rang 1')).toBe(1)
  })

  // Un « é » précomposé et un « e » suivi de l'accent combinant sont le même mot (NFC).
  it('normalise en NFC avant de comparer', () => {
    expect(ordreMots('tricoté', 'tricoté')).toBe(1)
  })

  // Un mot est une suite de lettres et de chiffres : la ponctuation et la mise en forme MD ne comptent pas.
  it('découpe les mots sur tout ce qui n\'est ni lettre ni chiffre', () => {
    expect(ordreMots('**Rang 1 :** 2m, 1j.', 'rang 1 2m 1j')).toBe(1)
  })

  // Un mot en plus d'un côté abaisse la mesure sans l'annuler : 2 × 2 / (2 + 3).
  it('compte les mots de chaque côté dans le dénominateur', () => {
    expect(ordreMots('a b', 'a x b')).toBeCloseTo(4 / 5, 12)
  })
})

describe('multicol-list.json : la liste versionnée des onze patrons', () => {
  const liste = JSON.parse(readFileSync(join(LAB, 'multicol-list.json'), 'utf8'))

  // La spec §7 fixe onze patrons, identifiants uniques.
  it('compte onze patrons aux identifiants uniques', () => {
    expect(liste).toHaveLength(11)
    expect(new Set(liste.map(([id]) => id)).size).toBe(11)
  })

  // Chemins seulement, relatifs à la racine Patrons/ : aucun chemin absolu de la machine dans le dépôt.
  it('ne porte que des chemins relatifs vers un PDF et une référence MD', () => {
    for (const [id, pdf, ref] of liste) {
      expect(typeof id).toBe('string')
      expect(pdf.startsWith('/')).toBe(false)
      expect(ref.startsWith('/')).toBe(false)
      expect(pdf.toLowerCase().endsWith('.pdf')).toBe(true)
      expect(ref.endsWith('.md')).toBe(true)
    }
  })
})
